FROM node:alpine

RUN mkdir -p /usr/src/jurnal-be && chown -R node:node /usr/src/jurnal-be

WORKDIR /usr/src/jurnal-be

COPY package.json yarn.lock ./

USER node

RUN yarn install --pure-lockfile

COPY --chown=node:node . .

EXPOSE 3000

CMD [ "yarn", "start" ]
