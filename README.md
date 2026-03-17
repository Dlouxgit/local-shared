# LAN Share（局域网匿名文件共享）

一个极简的局域网文件共享服务：匿名上传、匿名下载、网页列表浏览。适合临时在内网传文件用。

## 运行

需要 Go（已用标准库实现，无额外依赖）。

```bash
# 在项目根目录
go run . -addr :8080
```

如果你的环境对 Go 默认缓存目录没有写权限，可指定一个可写的 `GOCACHE`：

```bash
env GOCACHE=/tmp/go-build-cache go run . -addr :8080
```

浏览器打开：

- `http://<你的机器IP>:8080/`

上传的文件会保存到：`public/uploads/`（也会通过 `/<uploads>/<文件名>` 直接访问下载）。

## 常用参数

- `-addr`：监听地址（默认 `:8080`，要给同事访问通常用 `0.0.0.0:8080`）
- `-public`：静态目录（默认 `./public`）
- `-uploads`：上传目录（默认 `uploads`，会创建在 `-public` 目录下）
- `-max-upload-mb`：单次请求最大上传大小（默认 `2048` MB）

## 部署到服务器（示例）

```bash
go build -o lan-share .
./lan-share -addr 0.0.0.0:8080 -public ./public
```

## Docker

构建镜像：

```bash
docker build -t lan-share:latest .
```

运行（端口映射 + 持久化 uploads）：

```bash
mkdir -p ./uploads
docker run --rm -p 8080:8080 -v "$PWD/uploads:/app/public/uploads" lan-share:latest
```

同事访问：

- `http://<刀片机内网IP>:8080/`

## 注意

本项目默认“完全匿名”，任何能访问到端口的人都可以上传文件：建议只在可信局域网使用，并用防火墙限制来源网段，避免被占满磁盘。
