// 油价变化提醒 - Loon 定时脚本
// 数据源: 中石化官方今日油价 https://cx.sinopecsales.com/yjkqiantai/core/main
// 接口: POST https://cx.sinopecsales.com/yjkqiantai/data/switchProvince, body {"provinceId":"44"}
// 返回 JSON 里的 provinceData.GAS_92 / GAS_95 / GAS_98 / CHECHAI_0, START_DATE 是现价生效日期
// 用法: 配合 oil-price.plugin 使用, 每天 08:00 运行一次
// 首次运行会记录当前油价, 之后只有价格变化时才通知
//
// 插件参数 (插件 [Argument] 里设置, 脚本通过 $argument 收到):
//  province  省份, 如: 广东 / 北京 / 上海 / 浙江 / 江苏 / 四川 等
//  fuel      油种: 92 / 95 / 98 / 0, 对应 92号汽油 / 95号汽油 / 98号汽油 / 0号柴油
// 不用插件时, 也可以直接改下面两行默认值

var DEFAULT_PROVINCE = "广东";
var DEFAULT_FUEL = "92";

var API_URL = "https://cx.sinopecsales.com/yjkqiantai/data/switchProvince";
var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

// 省份名 -> 中石化 provinceId (来自官网 cityList)
var PROVINCE_IDS = {
  "北京": "11", "天津": "12", "河北": "13", "山西": "14", "内蒙古": "15",
  "辽宁": "21", "吉林": "22", "黑龙江": "23", "上海": "31", "江苏": "32",
  "浙江": "33", "安徽": "34", "福建": "35", "江西": "36", "山东": "37",
  "河南": "41", "湖北": "42", "湖南": "43", "广东": "44", "广西": "45",
  "海南": "46", "重庆": "50", "四川": "51", "贵州": "52", "云南": "53",
  "西藏": "54", "陕西": "61", "甘肃": "62", "青海": "63", "宁夏": "64", "新疆": "65"
};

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
          if (typeof obj.fuel) opts.fuel = String(obj.fuel);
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

// 油种对应接口里的字段: 92 -> GAS_92, 95 -> GAS_95, 98 -> GAS_98, 0号柴油 -> CHECHAI_0
var fuelField = { "92": "GAS_92", "95": "GAS_95", "98": "GAS_98", "0": "CHECHAI_0" }[fuel] || "GAS_92";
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

// 解析中石化接口返回: 取 provinceData, 没有就取第一个价区的 areaData
function parseSinopec(body) {
  var obj = JSON.parse(body);
  if (!obj || !obj.data) return null;
  var d = obj.data.provinceData;
  if (!d && obj.data.area && obj.data.area.length > 0) d = obj.data.area[0].areaData;
  if (!d) return null;
  var v = d[fuelField];
  if (v == null || isNaN(Number(v))) return null;
  return { price: Number(v).toFixed(2), updateTime: d.START_DATE || "" };
}

$httpClient.post(
  {
    url: API_URL,
    headers: { "Content-Type": "application/json", "User-Agent": UA },
    body: JSON.stringify({ provinceId: PROVINCE_IDS[province] || "44" })
  },
  function (error, response, data) {
    if (error || !data) {
      $notification.post("油价提醒", "获取油价失败", "请检查网络, 下次定时任务再试");
      $done();
      return;
    }
    var result = null;
    try { result = parseSinopec(data); } catch (e) {}
    if (!result) {
      $notification.post("油价提醒", "解析油价失败", "没有在接口里找到 " + province + " 的油价, 数据源可能改版了");
      $done();
      return;
    }
    var price = result.price;
    var updateTime = result.updateTime;
    if (isManual) {
      try { $persistentStore.write(price, storeKey); } catch (e) {}
      $notification.post(
        "当前油价",
        province + " " + fuelName + " " + price + "元/升",
        "现价生效于 " + (updateTime || "今天")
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
        "已记录当前油价" + (updateTime ? ", 现价生效于 " + updateTime : "") + ", 下次变化时提醒你"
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
      "油价" + dir + Math.abs(parseFloat(diff)).toFixed(2) + "元/升" + (updateTime ? ", 现价生效于 " + updateTime : "")
    );
    $done();
  }
);
