FROM node:22-alpine AS dependencies
WORKDIR /workspace/backend
COPY backend/package*.json ./
RUN npm install

FROM node:22-alpine AS build
WORKDIR /workspace/backend
COPY --from=dependencies /workspace/backend/node_modules ./node_modules
COPY backend/ ./
COPY prisma/ ../prisma/
RUN npx prisma generate --schema ../prisma/schema.prisma
RUN npm run build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /workspace/backend
COPY --from=build /workspace/backend/package*.json ./
COPY --from=build /workspace/backend/node_modules ./node_modules
COPY --from=build /workspace/backend/dist ./dist
COPY --from=build /workspace/prisma ../prisma
EXPOSE 3000
CMD ["node", "dist/main"]
