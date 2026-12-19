# OpenPDrive 1.3.0

OpenPDrive 是指针迭代基于 Cloudreve 社区版 4.20.0 二次开发的自托管网盘。它提供匿名文件收集、多人协作、Markdown 公告、分享审核、直链流量包、积分与在线支付、按月或按年购买的用户组套餐、存储扩容、AI 资料问答和智能整理。前后端源码都在这个仓库，克隆后即可构建。

[项目主页](https://www.ctspace.xyz) · [使用说明](OpenPDrive.md) · [项目公告](ANNOUNCEMENTS.md) · [反馈问题](https://github.com/PointerItera/OpenPDrive/issues)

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

界面优先使用本机的 MiSans，其余环境回退到系统字体。仓库不附带小米字体文件。[MiSans 下载页](https://hyperos.mi.com/font/zh/download/)
