// 油价变化提醒 - Loon 定时脚本
// 数据源: https://m.wannianli.tianqi.com/jisuanqi/youjia
// 用法: 配合 oil-price.plugin 使用, 每天 08:00 运行一次
// 首次运行会记录当前油价, 之后只有价格变化时才通知
//
// 插件参数 (插件 [Argument] 里设置, 脚本通过 $argument 收到):
//  province  省份, 如: 广东 / 北京 / 上海 / 浙江 / 江苏 / 四川 等, 深圳也可以
//  fuel      油种: 92 / 95 / 98 / 0, 对应 92号汽油 / 95号汽油 / 98号汽油 / 0号柴油
// 不用插件时, 也可以直接改下面两行默认值

var DEFAULT_PROVINCE = "广东";
var DEFAULT_FUEL = "92";

var URL = "https://m.wannianli.tianqi.com/jisuanqi/youjia";
var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

function getOptions() {
  var opts = { province: DEFAULT_PROVINCE, fuel: DEFAULT_FUEL };
  try {
    var arg = (typeof $argument !== "undefined") ? $argument : null;
    if (arg && typeof arg === "object") {
      if (typeof arg.province === "string" && arg.province) opts.province = arg.province;
      if (typeof arg.fuel === "string" && arg.fuel) opts.fuel = arg.fuel;
      // 兼容数字形式的油种
      if (typeof arg.fuel === "number") opts.fuel = String(arg.fuel);
    } else if (typeof arg === "string" && arg) {
      try {
        var obj = JSON.parse(arg);
        if (obj && typeof obj === "object") {
          if (typeof obj.province === "string" && obj.province) opts.province = obj.province;
          if (obj.fuel) opts.fuel = String(obj.fuel);
        }
      } catch (e) {
        var parts = arg.split("&");
        for (var i = 0; i < parts.length; i++) {
          var kv = parts[i].split("=");
          if (kv.length === 2) {
            if (kv[0] === "province") opts.province = decodeURIComponent(kv[1]);
            if (kv[0] === "fuel") opts.fuel = decodeURIComponent(kv[1]);
          }
        }
      }
    }
  } catch (e) {}
  return opts;
}

var opts = getOptions();
var province = opts.province;
var fuel = String(opts.fuel);
var storeKey = "oil_price_last_" + province + "_" + fuel;

// 油种在表格里的位置: 92是第1个价格, 95是第2个, 98是第3个, 0号柴油是第4个
var fuelIndex = { "92": 0, "95": 1, "98": 2, "0": 3 }[fuel];
if (fuelIndex === undefined) fuelIndex = 0;
var fuelName = { "92": "92号汽油", "95": "95号汽油", "98": "98号汽油", "0": "0号柴油" }[fuel] || "92号汽油";

// 手动查看模式: 从 Generic 脚本入口点进来时, $script.name 是 Generic 的 tag
// 比如 “查看当前油价”, 这时不管价格变没变都直接通知当前油价
var isManual = false;
try {
  if (typeof $script !== "undefined" && $script && $script.name) {
    var _n = String($script.name);
    if (_n.indexOf("查看") !== -1 || _n.indexOf("手动") !== -1) isManual = true;
  }
  if (typeof $argument !== "undefined" && $argument && typeof $argument === "object" && $argument.mode === "check") isManual = true;
} catch (e) {}

function parsePrice(text, province, index) {
  // 先去掉 HTML 标签, 变成纯文本, 再按“地区名 + 4个价格”匹配
  // 例如: 广东 7.70 8.34 9.24 7.24
  var plain = text.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ");
  plain = plain.replace(/\s+/g, " ");
  var esc = province.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  var re = new RegExp(esc + "\\s+(\\d+\\.\\d{2})\\s+(\\d+\\.\\d{2})\\s+(\\d+\\.\\d{2})\\s+(\\d+\\.\\d{2})");
  var m = plain.match(re);
  if (!m) return null;
  return m[1 + index];
}

function parseUpdateTime(text) {
  var m = text.match(/汽油柴油价格表最新时间[：:]\s*([0-9-]+\s*[0-9:]+)/);
  return m ? m[1] : "";
}

$httpClient.get(
  { url: URL, headers: { "User-Agent": UA } },
  function (error, response, data) {
    if (error || !data) {
      $notification.post("油价提醒", "获取油价失败", "请检查网络, 下次定时任务再试");
      $done();
      return;
    }
    var price = parsePrice(data, province, fuelIndex);
    if (!price) {
      $notification.post("油价提醒", "解析油价失败", "没有在页面里找到 " + province + " 的油价, 数据源可能改版了");
      $done();
      return;
    }
    var updateTime = parseUpdateTime(data);
    if (isManual) {
      try { $persistentStore.write(price, storeKey); } catch (e) {}
      $notification.post(
        "当前油价",
        province + " " + fuelName + " " + price + "元/升",
        "数据更新于 " + (updateTime || "今天")
      );
      $done();
      return;
    }
    var last = null;
    try { last = $persistentStore.read(storeKey); } catch (e) {}
    if (!last) {
      try { $persistentStore.write(price, storeKey); } catch (e) {}
      $notification.post(
        "油价提醒",
        province + " " + fuelName + " " + price + "元/升",
        "已记录当前油价" + (updateTime ? ", 数据更新于 " + updateTime : "") + ", 下次变化时提醒你"
      );
      $done();
      return;
    }
    if (last === price) {
      // 没变化就不打扰
      $done();
      return;
    }
    var diff = (parseFloat(price) - parseFloat(last)).toFixed(2);
    var dir = parseFloat(diff) > 0 ? "涨了" : "降了";
    try { $persistentStore.write(price, storeKey); } catch (e) {}
    $notification.post(
      "油价变化",
      province + " " + fuelName + " " + last + " → " + price + "元/升",
      "油价" + dir + Math.abs(parseFloat(diff)).toFixed(2) + "元/升" + (updateTime ? ", 数据更新于 " + updateTime : "")
    );
    $done();
  }
);
