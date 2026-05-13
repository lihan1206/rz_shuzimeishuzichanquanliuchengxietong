FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
RUN npm config set registry https://registry.npmmirror.com
RUN npm ci

COPY prisma ./prisma
RUN npx prisma generate

COPY src ./src
COPY uploads ./uploads

EXPOSE 8000

CMD ["sh", "-c", "sleep 5 && npx prisma db push && node prisma/seed.js && node src/index.js"]
