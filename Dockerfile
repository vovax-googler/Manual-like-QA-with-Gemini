FROM node:20-slim

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

RUN mkdir -p public/videos

EXPOSE 8080

CMD ["node", "index.js"]
