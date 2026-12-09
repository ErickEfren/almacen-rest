FROM node:22-alpine
WORKDIR /app
COPY package.json iniciar.js ./
COPY src ./src
COPY rest ./rest
COPY web ./web
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080
EXPOSE 8080
USER node
CMD ["node", "iniciar.js"]
