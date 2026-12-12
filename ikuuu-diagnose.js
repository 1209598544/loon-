// ikuuu 连通性诊断：依次用不同出口请求 ikuuu.org 和对照站，结果弹通知
var tests = [
  { name: "ikuuu直连", url: "https://ikuuu.org/user", node: "DIRECT" },
  { name: "ikuuu节点选择", url: "https://ikuuu.org/user", node: "节点选择" },
  { name: "ikuuu跟随规则", url: "https://ikuuu.org/user", node: null },
  { name: "对照直连", url: "https://www.baidu.com/", node: "DIRECT" },
  { name: "对照节点选择", url: "https://www.google.com/", node: "节点选择" }
];
var results = [];
function run(i) {
  if (i >= tests.length) {
    $notification.post("ikuuu 诊断", "结果", results.join("\n"));
    $done();
    return;
  }
  var t = tests[i];
  var opts = { url: t.url, timeout: 10, headers: { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15" } };
  if (t.node) opts.node = t.node;
  var start = Date.now();
  $httpClient.get(opts, function (error, response, data) {
    var ms = Date.now() - start;
    if (error) results.push(t.name + ": 失败 " + ms + "ms " + String(error).substring(0, 80));
    else results.push(t.name + ": OK 状态" + (response ? response.status : "?") + " " + ms + "ms");
    run(i + 1);
  });
}
run(0);
