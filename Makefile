# 用法：
#   make release                                          # 构建前端 + 构建 amd64 镜像 + 推送（版本 tag 和 latest）
#   make image                                            # 只在本机构建镜像，不推送
#   make check                                            # 可选的本机检查：go 编译 + 前端 eslint（需要本机 Go 环境正常）
# 可选变量：PLATFORM（默认 linux/amd64）、VERSION（默认 日期-git短哈希）
# 推送前需要先 `docker login`。镜像里不含配置和密钥，见 README.md。

DOCKER_USER ?=
IMAGE_NAME  ?= next-terminal
# 个人变量可写在不提交的 make.local 里
-include make.local
PLATFORM    ?= linux/amd64
VERSION     ?= $(shell date +%Y%m%d)-$(shell git rev-parse --short HEAD 2>/dev/null || echo nogit)
IMAGE       := $(DOCKER_USER)/$(IMAGE_NAME)

# ~/.docker/config.json 里的代理是 127.0.0.1:7890（Mac 上的 Clash）。Docker 会把它原样注入构建容器，
# 但容器里的 127.0.0.1 是容器自己，连不上（go mod 报 proxyconnect ... connection refused）。
# 所以构建时显式改成 host.docker.internal:7890，它在容器里指向你的 Mac，也就是用 Mac 上的 Clash。
# 前提：Clash 要开启「允许局域网连接」（Allow LAN），否则容器连不上。
# 不想走代理：make release BUILD_PROXY=      换端口：make release BUILD_PROXY=http://host.docker.internal:7897
BUILD_PROXY ?= http://host.docker.internal:7890
PROXY_ARGS  := --build-arg HTTP_PROXY=$(BUILD_PROXY) --build-arg HTTPS_PROXY=$(BUILD_PROXY) \
               --build-arg http_proxy=$(BUILD_PROXY) --build-arg https_proxy=$(BUILD_PROXY)

.PHONY: help check guard web image push release

help:
	@sed -n '1,9p' Makefile

check:
	go build -o /dev/null .
	cd web && npx eslint src --ignore-pattern '**/*.test.js' --ignore-pattern '**/*.smoke.test.js'

# Dockerfile 会复制 web/build，所以每次打镜像前都要重新构建前端
web:
	cd web && yarn install --frozen-lockfile && yarn build

# 先检查用户名，避免白白跑完前端构建才报错
guard:
	@test -n "$(DOCKER_USER)" || (echo "请指定 DOCKER_USER，例如：make release DOCKER_USER=yourname" && exit 1)

image: guard web
	docker buildx build $(PROXY_ARGS) --platform $(PLATFORM) -t $(IMAGE):$(VERSION) -t $(IMAGE):latest --load .

push: guard web
	docker buildx build $(PROXY_ARGS) --platform $(PLATFORM) -t $(IMAGE):$(VERSION) -t $(IMAGE):latest --push .

# release 不依赖本机的 Go：Go 程序在 Docker 里编译，只需要本机有 node/yarn 和 Docker
release: guard push
	@echo "已推送 $(IMAGE):$(VERSION) 和 $(IMAGE):latest"
	@echo "服务器上更新：cd /opt/next-terminal && docker compose pull && docker compose up -d"
