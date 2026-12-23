FROM node:22-alpine AS dependencies
WORKDIR /app
COPY backend/package*.json ./
RUN npm install

FROM node:22-alpine AS build
WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY backend/ ./
COPY prisma/ ../prisma/
RUN npx prisma generate --schema ../prisma/schema.prisma
RUN npm run build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package*.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/../prisma ./prisma
EXPOSE 3000
CMD ["node", "dist/main"]