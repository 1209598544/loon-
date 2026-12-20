# 学习示例·结构全家桶

一个干净的 Loon 插件示例，把常见结构都放齐了，只对 example.com 生效，不碰任何真实网站。

## 两个文件

- `learning-example.plugin` — 插件本体：参数开关、脚本、Rewrite、MITM 四个区，每区都有注释
- `learning-example.js` — 脚本本体：一个文件分三种触发（定时 / 请求 / 响应），逐行注释

## 怎么对照着看

| 插件里的区 | 干什么 | 脚本里对应哪段 |
|---|---|---|
| `[Argument]` | 插件页面里的开关、下拉、输入框 | `readArgs()` 读参数 |
| `[Script]` cron 行 | 每天 9 点自动跑 | 没有 `$request` 的分支 |
| `[Script]` http-request 行 | 请求发出前跑 | 有 `$request` 没 `$response` 的分支 |
| `[Script]` http-response 行 | 响应回来后跑 | 两个都有的分支 |
| `[Rewrite]` | 不写脚本的简单规则（拒绝、重定向） | 不需要脚本 |
| `[MITM]` | 哪些 https 域名能被脚本看到 | 只写需要的域名，别写 `*` |

## 想装到手机上试

已托管到你自己的 GitHub 仓库 `1209598544/loon-`，导入链接：

```text
https://raw.githubusercontent.com/1209598544/loon-/main/learning-example.plugin
```

## 练手顺序建议

1. 先改 `[Argument]` 里通知的话，装上看 9 点通知变没变
2. 改 cron 时间，比如 `"*/5 * * * *"` 每 5 分钟触发一次，练完改回来
3. 把响应分支里注释掉的改 JSON 代码打开，只对自己的测试接口练
