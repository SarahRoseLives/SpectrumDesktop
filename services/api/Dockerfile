FROM golang:1.27-alpine AS build

WORKDIR /src

COPY go.mod go.sum ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/forge-api . \
    && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/forge-admin ./cmd/forge-admin \
    && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/forge-app ./cmd/forge-app

FROM alpine:3.22

RUN adduser -D -u 10001 forge
COPY --from=build /out/forge-api /usr/local/bin/forge-api
COPY --from=build /out/forge-admin /usr/local/bin/forge-admin
COPY --from=build /out/forge-app /usr/local/bin/forge-app

USER forge
EXPOSE 8080
ENTRYPOINT ["forge-api"]
