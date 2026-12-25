// 节点吞吐量测试：长按节点运行，或在插件里手动运行测当前策略组
const arg = (typeof $argument === "object" && $argument) || {};
const sizeMB = Number(arg.size_mb || 10);
const params = (typeof $environment !== "undefined" && $environment && $environment.params) || {};
const node = params.node || arg.policy || "节点选择";
const bytes = sizeMB * 1024 * 1024;
const url = "https://speed.cloudflare.com/__down?bytes=" + bytes + "&r=" + Date.now();
const start = Date.now();
$httpClient.get({ url: url, node: node, timeout: 120000, "binary-mode": true }, function (err, resp, data) {
  const sec = (Date.now() - start) / 1000;
  if (err) {
    $notification.post("节点测速失败", node, String(err));
  } else {
    const len = data ? data.length : bytes;
    const mbps = (len * 8) / sec / 1000000;
    $notification.post("节点吞吐量", node, sizeMB + "MB 用时 " + sec.toFixed(1) + "s，约 " + mbps.toFixed(1) + " Mbps（" + (mbps / 8).toFixed(1) + " MB/s）");
  }
  $done();
});
