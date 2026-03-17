# syntax=docker/dockerfile:1

FROM golang:1.26-alpine AS build
WORKDIR /src

COPY go.mod ./
COPY main.go ./

RUN CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o /out/lan-share .

FROM alpine:3.20
WORKDIR /app

RUN addgroup -S app && adduser -S -G app app

COPY --from=build /out/lan-share /app/lan-share
COPY public /app/public

RUN mkdir -p /app/public/uploads && chown -R app:app /app/public/uploads

EXPOSE 8080
USER app

ENTRYPOINT ["/app/lan-share"]
CMD ["-addr", ":8080", "-public", "/app/public"]

