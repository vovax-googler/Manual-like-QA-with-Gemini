require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { GoogleGenAI } = require('@google/genai');

const app = express();
const port = parseInt(process.env.PORT) || process.argv[3] || 8080;

if (!process.env.GEMINI_API_KEY) {
  console.warn('WARNING: GEMINI_API_KEY not set in .env — the Try-On feature will not work.');
}

const genAI = process.env.GEMINI_API_KEY
  ? new GoogleGenerativeAI(process.env.GEMINI_API_KEY)
  : null;

const genAIVideo = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
  : null;

app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')))
  .set('views', path.join(__dirname, 'views'))
  .set('view engine', 'ejs');

app.get('/', (req, res) => {
  res.render('index');
});

const COSTUME_PROMPTS = {
  clown: 'wearing a vibrant colorful clown costume with a ruffled polka-dot collar, red nose, and a tiny polka-dot hat',
  superhero: 'wearing a superhero costume with a bold red cape and a blue chest piece with a star emblem',
  pirate: 'wearing a pirate costume with a tricorne hat, striped bandana, and an eye patch',
  dinosaur: 'wearing a cute green dinosaur costume with soft spikes running along the back',
  royal: 'wearing a royal king costume with a velvet red cape trimmed in white faux fur and a shiny golden crown'
};

app.post('/api/tryon', async (req, res) => {
  try {
    const { image, mimeType, costume } = req.body;

    if (!genAI) {
      return res.status(500).json({ error: 'GEMINI_API_KEY is not configured in .env' });
    }
    if (!image) {
      return res.status(400).json({ error: 'Image is required' });
    }

    const model = genAI.getGenerativeModel({
      model: 'gemini-3.1-flash-image-preview',
      generationConfig: { responseModalities: ['IMAGE', 'TEXT'] }
    });

    const costumeDesc = COSTUME_PROMPTS[costume] || COSTUME_PROMPTS.clown;
    const prompt = `Edit this photo to show the dog ${costumeDesc}. Keep the exact same dog breed, pose, and background. Make the costume look realistic, well-fitted, and like a real photograph. Do not change the dog's face or body shape.`;

    const result = await model.generateContent([
      { inlineData: { mimeType: mimeType || 'image/jpeg', data: image } },
      prompt
    ]);

    const parts = result.response.candidates[0].content.parts;
    const imagePart = parts.find(p => p.inlineData);

    if (imagePart) {
      res.json({
        image: imagePart.inlineData.data,
        mimeType: imagePart.inlineData.mimeType
      });
    } else {
      res.status(500).json({ error: 'No image was generated. Try again.' });
    }
  } catch (error) {
    console.error('Gemini API error:', error);
    res.status(500).json({ error: error.message || 'Failed to generate costume image' });
  }
});

const VIDEO_COSTUME_PROMPTS = {
  clown: 'wearing a vibrant colorful clown costume with a ruffled polka-dot collar and a tiny polka-dot hat',
  superhero: 'wearing a superhero costume with a bold red cape and a blue chest piece with a star emblem',
  pirate: 'wearing a pirate costume with a tricorne hat and a striped bandana',
  dinosaur: 'wearing a cute green dinosaur costume with soft spikes running along the back',
  royal: 'wearing a royal king costume with a velvet red cape trimmed in white faux fur and a shiny golden crown'
};

app.post('/api/generate-video', async (req, res) => {
  try {
    const { image, mimeType, costume } = req.body;

    if (!genAIVideo) {
      return res.status(500).json({ error: 'GEMINI_API_KEY is not configured in .env' });
    }
    if (!image) {
      return res.status(400).json({ error: 'Image is required' });
    }

    const costumeDesc = VIDEO_COSTUME_PROMPTS[costume] || VIDEO_COSTUME_PROMPTS.clown;
    const prompt = `Make the pet in this image stand happily and move its head around cheerfully. Keep everything else in the image exactly the same — same background, same costume, same pose position. Only animate the pet's head movement and happy expression.`;

    let operation = await genAIVideo.models.generateVideos({
      model: 'veo-3.1-generate-preview',
      prompt: prompt,
      image: {
        imageBytes: image,
        mimeType: mimeType || 'image/png',
      },
      config: {
        aspectRatio: '16:9',
        durationSeconds: 4,
      },
    });

    while (!operation.done) {
      await new Promise((resolve) => setTimeout(resolve, 10000));
      operation = await genAIVideo.operations.getVideosOperation({
        operation: operation,
      });
    }

    const videoFile = operation.response.generatedVideos[0].video;
    const filename = `${crypto.randomUUID()}.mp4`;
    const outputPath = path.join(__dirname, 'public', 'videos', filename);

    await genAIVideo.files.download({
      file: videoFile,
      downloadPath: outputPath,
    });

    res.json({ videoUrl: `/videos/${filename}` });
  } catch (error) {
    console.error('Veo API error:', error);
    res.status(500).json({ error: error.message || 'Failed to generate video' });
  }
});

app.listen(port, () => {
  console.log(`Listening on http://localhost:${port}`);
});
