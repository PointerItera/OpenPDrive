# OpenPDrive 2.0.0

OpenPDrive 是指针迭代基于 Cloudreve 社区版 4.20.0 二次开发的自托管网盘。它提供匿名文件收集、多人协作、Markdown 公告、分享审核、直链流量包、积分与在线支付、按月或按年购买的用户组套餐、存储扩容、AI 资料问答和智能整理。前后端源码都在这个仓库，克隆后即可构建。

[项目主页](https://www.ctspace.xyz) · [使用说明](OpenPDrive.md) · [项目公告](ANNOUNCEMENTS.md) · [反馈问题](https://github.com/PointerItera/OpenPDrive/issues)

## 安装与升级

在 [2.0.0 发布页](https://github.com/PointerItera/OpenPDrive/releases/tag/v2.0.0) 下载 Windows 或 Linux 的 x86-64 压缩包，核对 `SHA256SUMS` 后解压。程序已内嵌网页，直接运行 `openpdrive.exe` 或 `./openpdrive`。首次启动时请限制外部访问，完成首个管理员账号注册后再开放站点。

2.0 新增首页每日签到和动态古诗、邀请奖励、赞助榜、个性化文件夹和新上传自动分流。商店可分别设置积分和人民币价格。升级前请阅读 [2.0 功能与升级说明](docs/2.0.md)。

## 从源码构建

准备 Go 1.26.5、Node.js 22、Yarn Classic 1.22 和 Python 3.10 或更新版本。首次构建需要联网安装依赖。

```sh
git clone https://github.com/PointerItera/OpenPDrive.git
cd OpenPDrive
python build_frontend.py
go build -o openpdrive .
./openpdrive
```

Windows 下最后两步使用 `go build -o openpdrive.exe .` 和 `.\openpdrive.exe`。首次启动请限制访问范围并亲自注册，第一个注册账号自动成为管理员。请自行配置站点地址、存储和外部服务，妥善保存运行目录下的数据库与密钥。

## 更新公告

- **项目公告** 由管理面板首页从本仓库 `main` 分支的 [ANNOUNCEMENTS.md](ANNOUNCEMENTS.md) 读取。修改文件并提交后，刷新卡片即可查看更新。GitHub 缓存可能带来短暂延迟。修改公告无需重新编译。
- **站点公告** 在自己部署的后台「公告管理」中发布和撤回，通知本实例用户。

## 源码与许可

基于 [Cloudreve 后端](https://github.com/cloudreve/Cloudreve/tree/4ed77c12b03fc4bba6b42cc06b941e35166aa2ad) 和 [Cloudreve 前端](https://github.com/cloudreve/frontend/tree/092c1f54dfbead46213fc7d389283d8528779fc9)。2026 年 12 月 19 日发布 OpenPDrive 初始源码快照，主要修改见[功能说明](OpenPDrive.md)。保留上游 [GPL v3 许可证](LICENSE) 和[原始文档](docs/upstream/README_zh-CN.md)。

公开发行包优先使用设备上的 MiSans，未安装时回退到系统字体。仓库与发行包不附带字体文件。需要由站点提供字体时，可从[小米 MiSans 下载页](https://hyperos.mi.com/font/zh/download/)获取原版网页字体，将 `MiSans-Regular.woff2`、`MiSans-Medium.woff2` 和 `MiSans-Bold.woff2` 放入 `assets/src/fonts/` 后构建前端。
