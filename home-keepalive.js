// 回家通道保活：每 5 分钟经 muse 节点静默探一次旁路由，保持 Tailscale 直连映射不过期、网络切换后自动重连。不弹通知。
const t = Date.now();
$httpClient.get({ url: "http://192.168.5.37/", node: "muse", timeout: 10000 }, (e, r, d) => {
  console.log("home-keepalive " + (e ? "fail" : "ok " + r.status) + " " + (Date.now() - t) + "ms");
  $done();
});
