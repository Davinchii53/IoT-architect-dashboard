FROM node:22-slim
WORKDIR /app
ENV TZ=Asia/Jakarta
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY index.js ./
CMD ["node", "index.js"]
