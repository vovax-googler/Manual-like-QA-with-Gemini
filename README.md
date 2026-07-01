# Web manual-like QA with Gemini

*Co-authored by **Vova Hotyakov** (Cloud Solution Architect & Developer)*

---

Every time someone ships a feature, whether a human developer or an AI coding agent, somebody should open the live website and click through it to confirm nothing broke. Today, with the rise of AI coding agents, the volume of new features being deployed is more sustained than ever, making QA testing an even greater challenge. Yet, that manual QA pass quickly becomes a major bottleneck when teams try to move fast.

This article shows how to automate that pass with Gemini computer use: AI browser automation that looks at your rendered page and drives it like a person, wired directly into your CI/CD pipeline. Unlike script-based E2E testing that binds to brittle DOM selectors and breaks on every layout refactor, a Gemini agent works from screen pixels, so it survives UI changes and can judge things selectors never could, such as whether a generated image was actually rendered on screen.

## What is computer-use-preview?

Computer use is a built-in capability natively integrated into the main Gemini 3.5 Flash model, evolving from its previous standalone version in Gemini 2.5. The integration of native computer use capabilities into Gemini 3.5 Flash allows developers to construct reliable agents capable of visual perception, reasoning, and execution across web, mobile, and desktop environments. This enhancement optimizes execution for sophisticated enterprise workflows, specifically targeting continuous software testing and multi-application knowledge tasks.

In order to implement the Computer Use capability, Google published an open reference implementation: [google-gemini/computer-use-preview](https://github.com/google-gemini/computer-use-preview).

In a few words, the tool runs a simple loop:

1. Take a screenshot of the current page.
2. The model picks the next action (e.g., click, type, or scroll) at normalized `0–1000` coordinates.
3. A driver translates those coordinates and performs the action in a real browser. The reference implementation offers **Playwright** or **Browserbase** as available options for the execution environment.
4. Repeat until the goal is reached.

The result is effectively a fleet of testing agents that you steer with a natural language goal instead of hand-written selectors.

## The idea: manual-like QA as a pipeline step

We have decided to take this capability to the next level, and we have developed a dedicated package on GitHub, on top of Google's Computer Use reference implementation, to transform manual QA testing into a fully automated pipeline step that triggers seamlessly on every GitHub Pull Request.

The package offers a structured workflow that begins when a feature is planned or developed, triggering the creation of a testing prompt in a plain Markdown file (`manual_qa.md`). Then, when a Pull Request (PR) is opened, an automated browser is activated with the relevant configuration to execute headless testing, performing the precise steps outlined in that file.

Within this framework, all testing instructions reside in a plain Markdown file, [`manual_qa.md`](./manual_qa.md), establishing it as the absolute source of truth for what to validate. Although the example provided in this repository is a simple, brief prompt, the text-based nature of `manual_qa.md` allows it to scale effortlessly alongside your engineering demands:

- **Sanity checks:** Validate a single happy-path workflow automatically on every incoming PR.
- **Full regression suites:** Execute extensive multi-flow scenarios during scheduled nightly runs.
- **Parallelized execution:** Distribute your entire test suite across multiple workers simultaneously (utilizing Cloud Build steps or a GitHub Actions matrix), where each individual worker utilizes its own Gemini QA agent to process a designated subset of scenarios concurrently.

## The workflow

We leverage a GitHub Action to execute the computer browser, though it can run on any virtual machine from a pool such as Cloud Build.

The script [`.github/workflows/computer-use-test.yml`](./.github/workflows/computer-use-test.yml) runs the testing agent on every Pull Request. It spins up a runner, installs Chromium, clones the reference implementation with relevant configuration, reads the query from `manual_qa.md`, and executes the headless testing agent:

```yaml
name: '🖥️ Computer Use Browser Test'

on:
  pull_request:
    types: [opened, synchronize, reopened]

jobs:
  browser-test:
    runs-on: 'ubuntu-latest'
    steps:
      - uses: 'actions/checkout@v4'
      - uses: 'actions/setup-python@v5'
        with: { python-version: '3.12' }

      - name: 'Clone computer-use-preview'
        run: |
          git clone https://github.com/google-gemini/computer-use-preview.git /tmp/cu
          cd /tmp/cu && python3 -m venv .venv && source .venv/bin/activate
          pip install -r requirements.txt
          playwright install --with-deps chromium

      - name: 'Run browser test'
        env:
          GEMINI_API_KEY: '${{ secrets.GEMINI_API_KEY }}'
          PLAYWRIGHT_HEADLESS: 'true'
        run: |
          cd /tmp/cu && source .venv/bin/activate
          QUERY=$(sed -n '/^## Query$/,$ { /^## Query$/d; /^$/d; p; }' \
            "${GITHUB_WORKSPACE}/manual_qa.md" | head -1)
          python main.py --query "$QUERY" --env="playwright"
```

When the run finishes, a small inline call to `gemini-2.5-flash` turns the raw agent log into a 3–5 line verdict, which is posted straight back onto the pull request:

> ## ❌ Browser Test Summary
> The agent reached the Try-On modal and selected the saved photo, but the costume endpoint returned a 500 error. The "Download" button never became active, so the run failed at the generation step.
>
> *Summary generated by Gemini*

Now every PR, whether it came from a person or an agent, gets a real, visual QA pass before anyone merges it.

## Example Repo

To demonstrate the power of this workflow with Gemini Computer Use in a real-world setting, we set up a mock e-commerce web application called **"Paw-Some Costumes"**. This demo site provides a practical example where you can choose a costume for your pet. Whenever a new change is introduced and a Pull Request (PR) is submitted, the Gemini Computer Use capability is automatically triggered to run tests.

## Getting Started

### 1. Get a Gemini API key

Create a key in [Google AI Studio](https://aistudio.google.com/apikey) (sign in with a Google account → **Create API key**). This single key powers the try-on image generation, the video generation, and the QA agent.

### 2. Run the app locally

```bash
# Install dependencies
npm install

# Provide your key via a .env file (never commit this file — it is gitignored)
echo "GEMINI_API_KEY=your_api_key_here" > .env

# Start the server (http://localhost:8080)
npm run dev     # auto-reload with nodemon
# or
npm start
```

The app reads `GEMINI_API_KEY` from the environment (`.env` locally). Without it, the site runs but the Try-On feature is disabled.

### 3. Configure the CI/CD QA agent (GitHub Actions)

The workflow reads the key from a repository secret named `GEMINI_API_KEY`:

1. Go to your repo → **Settings** → **Secrets and variables** → **Actions**.
2. Click **New repository secret**.
3. Name it `GEMINI_API_KEY` and paste your key as the value.

Edit [`manual_qa.md`](./manual_qa.md) to change *what* gets tested. On every Pull Request, the agent runs the query and posts its verdict as a PR comment.

### 4. (Optional) Deploy to Cloud Run via Cloud Build

[`cloudbuild.yaml`](./cloudbuild.yaml) builds the container and deploys it to Cloud Run, injecting the key through the `_GEMINI_API_KEY` substitution:

```bash
gcloud builds submit --substitutions=_GEMINI_API_KEY=your_api_key_here
```

For production, prefer storing the key in **Secret Manager** and referencing it, rather than passing it on the command line.

### Where each secret lives

| Environment | Where to set it | Name |
| --- | --- | --- |
| Local development | `.env` file in the project root | `GEMINI_API_KEY` |
| GitHub Actions (QA agent) | Repo → Settings → Secrets and variables → Actions | `GEMINI_API_KEY` |
| Cloud Build / Cloud Run deploy | `--substitutions` flag (or Secret Manager) | `_GEMINI_API_KEY` |

## Takeaways

These new capabilities enable you to resolve the bottleneck of high-volume QA testing requirements and check automatically, in a manual-like way, every new feature you ship.

- Gemini's new computer use capability allows developers to construct reliable agents capable of visual perception, reasoning, and execution across web, mobile, and desktop environments.
- The **"Manual-like QA with Gemini"** package is implemented on top of this capability to turn manual website QA into an automated CI/CD step, on each PR in GitHub.
- It's AI browser automation built on testing agents, vision-based, so it doesn't break when selectors or styles change.
- Your test plan is written in natural language: start with one sanity flow, grow into full E2E testing regression suites, and fan the work out across parallel workers when you need speed.

Dive into our "Manual-like QA with Gemini" package, Google's reference implementation, and the documentation via the Gemini API and Gemini Enterprise Agent Platform.

*Happy testing!*

## Disclaimer

This code is provided "as-is" as a demonstration only to illustrate a potential solution. The code does not constitute a Google product or service of any kind, and Google offers no support, warranties, or liability of any kind with its regard. Whoever chooses to use this code accepts all responsibility related to it, including for its implementation, use, and ongoing maintenance. For the avoidance of doubt, this code is not eligible for the Google Open Source Software Vulnerability Rewards Program.
