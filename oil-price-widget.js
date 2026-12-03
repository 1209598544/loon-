// 油价桌面小组件 - Scriptable 用
// 数据源: 现价 中石化官方今日油价 https://cx.sinopecsales.com/yjkqiantai/core/main
//        下次调整预测 https://energy.cngold.org/c/2026-11-30/c10911574.html (金投网)
// 用法:
//  1. iPhone 装 Scriptable App (App Store 免费)
//  2. 在 Scriptable 里点 + 新建脚本, 把这个文件全部内容粘贴进去, 保存, 名字随便, 比如 “油价”
//  3. 长按桌面 -> 添加小组件 -> 选 Scriptable -> 选小号或中号 -> 点小组件选刚才保存的脚本
//  4. 长按小组件 -> 编辑小组件 -> 参数里填省份, 比如 “广东”, 不填默认广东
// 小组件会由系统定时刷新, 点一下小组件也会刷新
// 只显示 92 和 95, 不显示 98 和柴油
// 底部显示下次调整日期和预计价格, 预计是机构预测, 每天会变, 最终以官方公布为准
//
// ===== 在这里改默认设置 =====
const DEFAULT_PROVINCE = "广东";
// ============================

const API_URL = "https://cx.sinopecsales.com/yjkqiantai/data/switchProvince";
const PREDICT_URL = "https://energy.cngold.org/c/2026-11-30/c10911574.html";

// 省份名 -> 中石化 provinceId (来自官网 cityList)
const PROVINCE_IDS = {
  "北京": "11", "天津": "12", "河北": "13", "山西": "14", "内蒙古": "15",
  "辽宁": "21", "吉林": "22", "黑龙江": "23", "上海": "31", "江苏": "32",
  "浙江": "33", "安徽": "34", "福建": "35", "江西": "36", "山东": "37",
  "河南": "41", "湖北": "42", "湖南": "43", "广东": "44", "广西": "45",
  "海南": "46", "重庆": "50", "四川": "51", "贵州": "52", "云南": "53",
  "西藏": "54", "陕西": "61", "甘肃": "62", "青海": "63", "宁夏": "64", "新疆": "65"
};

// 2026 年国内成品油调整时间表 (发改委, 每 10 个工作日一次, 共 25 轮)
const ADJUST_DATES_2026 = [
  "2026-01-06", "2026-01-20", "2026-02-03", "2026-02-24",
  "2026-03-09", "2026-03-23", "2026-04-07", "2026-04-21",
  "2026-05-08", "2026-05-21", "2026-06-04", "2026-06-18",
  "2026-07-03", "2026-07-17", "2026-07-31", "2026-08-14",
  "2026-08-28", "2026-09-11", "2026-09-24", "2026-10-15",
  "2026-10-29", "2026-11-12", "2026-11-26", "2026-12-10", "2026-12-24",
];

// 参数: 小组件设置里的参数, 就是省份, 比如 “广东”
let province = DEFAULT_PROVINCE;
try {
  const p = (typeof args !== "undefined" && args.widgetParameter) ? String(args.widgetParameter).trim() : "";
  if (p) province = p.split(/[,，、\s]+/)[0];
} catch (e) {}

// 中石化接口返回 JSON: data.provinceData 里有 GAS_92 / GAS_95 / GAS_98 / CHECHAI_0,
// 没有 provinceData 时取第一个价区的 areaData; START_DATE 是现价生效日期
function parseSinopec(obj) {
  if (!obj || !obj.data) return null;
  const d = obj.data.provinceData || (obj.data.area && obj.data.area[0] && obj.data.area[0].areaData);
  if (!d || d.GAS_92 == null) return null;
  const prices = [
    Number(d.GAS_92).toFixed(2),
    Number(d.GAS_95).toFixed(2),
    Number(d.GAS_98).toFixed(2),
    Number(d.CHECHAI_0).toFixed(2),
  ];
  // 2026-11-26 00:12:00 -> 11-26
  const updateTime = d.START_DATE ? d.START_DATE.replace(/^\d{4}-/, "").slice(0, 5) : "";
  return { prices, updateTime };
}

async function fetchPrices() {
  const req = new Request(API_URL);
  req.method = "POST";
  req.headers = {
    "Content-Type": "application/json",
    "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
  };
  req.body = JSON.stringify({ provinceId: PROVINCE_IDS[province] || "44" });
  req.timeoutInterval = 15;
  const obj = await req.loadJSON();
  const data = parseSinopec(obj);
  if (!data) throw new Error("parse failed");
  return data;
}

// 下次调整日期: 从 2026 年时间表里找第一个还没到的 (调整在当天 24 时)
function getNextAdjustment(now) {
  for (const d of ADJUST_DATES_2026) {
    const dt = new Date(d + "T24:00:00+08:00");
    if (dt.getTime() > now.getTime()) {
      const daysLeft = Math.floor((dt.getTime() - now.getTime()) / 86400000);
      const parts = d.split("-");
      return { dateStr: Number(parts[1]) + "月" + Number(parts[2]) + "日", daysLeft };
    }
  }
  return null;
}

// 下次调整预测: 从金投网文章里抓“预计上调/下调 X 元/吨”, 换算成每升
// 汽油 1 吨约 1350 升, 55 元/吨 ≈ 0.04 元/升; 抓不到就返回 null, 小组件只显示日期
function parsePrediction(text) {
  const plain = text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const m = plain.match(/预计(上调|下调)\s*(\d+)\s*元\/吨/);
  if (!m) return null;
  const yuanPerTon = Number(m[2]);
  const delta = Math.round(yuanPerTon / 1350 * 100) / 100;
  return { direction: m[1], yuanPerTon, delta };
}

async function fetchPrediction() {
  try {
    const req = new Request(PREDICT_URL);
    req.headers = { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" };
    req.timeoutInterval = 10;
    const html = await req.loadString();
    return parsePrediction(html);
  } catch (e) {
    return null;
  }
}

async function loadData() {
  const fm = FileManager.local();
  const cachePath = fm.joinPath(fm.cacheDirectory(), "oil-price-" + province + ".json");
  const next = getNextAdjustment(new Date());
  try {
    const data = await fetchPrices();
    const prediction = await fetchPrediction();
    const full = { ...data, prediction, next, fromCache: false };
    try { fm.writeString(cachePath, JSON.stringify({ ...full, savedAt: new Date().toISOString() })); } catch (e) {}
    return full;
  } catch (e) {
    try {
      if (fm.fileExists(cachePath)) {
        const cached = JSON.parse(fm.readString(cachePath));
        const prediction = await fetchPrediction();
        return { prices: cached.prices, updateTime: cached.updateTime || "", prediction, next, fromCache: true };
      }
    } catch (e2) {}
    throw e;
  }
}

function buildWidget(data) {
  const widget = new ListWidget();
  widget.setPadding(14, 16, 14, 16);
  const gradient = new LinearGradient();
  gradient.locations = [0, 1];
  gradient.colors = [new Color("#1c1c1e"), new Color("#2c2c2e")];
  widget.backgroundGradient = gradient;

  // 只显示 92 和 95, prices[0] 是 92, prices[1] 是 95
  const items = [
    { label: "92号", price: data.prices[0] },
    { label: "95号", price: data.prices[1] },
  ];

  // 顶部: 省份 + 更新时间
  const top = widget.addStack();
  top.layoutHorizontally();
  const title = top.addText(province + "油价");
  title.font = Font.boldSystemFont(14);
  title.textColor = new Color("#a1a1a6");
  top.addSpacer();
  const timeText = top.addText(data.updateTime ? "更新 " + data.updateTime : "");
  timeText.font = Font.systemFont(11);
  timeText.textColor = new Color("#8e8e93");
  widget.addSpacer(8);

  const isMedium = (typeof config !== "undefined" && config.widgetFamily === "medium") || (typeof config !== "undefined" && config.widgetFamily === "large");
  if (isMedium) {
    // 中号: 92 和 95 并排, 留白大一点
    const row = widget.addStack();
    row.layoutHorizontally();
    for (const item of items) {
      const col = row.addStack();
      col.layoutVertically();
      const lab = col.addText(item.label);
      lab.font = Font.systemFont(13);
      lab.textColor = new Color("#a1a1a6");
      col.addSpacer(4);
      const val = col.addText("¥" + item.price);
      val.font = Font.boldSystemFont(28);
      val.textColor = Color.white();
      row.addSpacer();
    }
  } else {
    // 小号: 92 一行, 95 一行, 干净
    for (const item of items) {
      const row = widget.addStack();
      row.layoutHorizontally();
      row.centerAlignContent();
      const lab = row.addText(item.label);
      lab.font = Font.systemFont(14);
      lab.textColor = new Color("#a1a1a6");
      row.addSpacer();
      const val = row.addText("¥" + item.price);
      val.font = Font.boldSystemFont(26);
      val.textColor = Color.white();
      widget.addSpacer(8);
    }
  }

  widget.addSpacer();
  // 底部: 下次调整日期 + 预计价格, 只写 92 和 95
  if (data.next) {
    const nextText = widget.addText("下次调整 " + data.next.dateStr + " 24时 · 还有 " + data.next.daysLeft + " 天");
    nextText.font = Font.systemFont(11);
    nextText.textColor = new Color("#d1d1d6");
    widget.addSpacer(2);
  }
  if (data.prediction && data.prediction.delta > 0) {
    const sign = data.prediction.direction === "下调" ? "↓" : "↑";
    const p92 = (Number(data.prices[0]) + (data.prediction.direction === "下调" ? -data.prediction.delta : data.prediction.delta)).toFixed(2);
    const p95 = (Number(data.prices[1]) + (data.prediction.direction === "下调" ? -data.prediction.delta : data.prediction.delta)).toFixed(2);
    const predText = widget.addText("预计 92 ¥" + p92 + " " + sign + data.prediction.delta.toFixed(2) + " · 95 ¥" + p95 + " " + sign + data.prediction.delta.toFixed(2));
    predText.font = Font.systemFont(11);
    predText.textColor = data.prediction.direction === "下调" ? new Color("#30d158") : new Color("#ffd60a");
  } else if (data.next) {
    const predText = widget.addText("预计价格待更新, 以官方公布为准");
    predText.font = Font.systemFont(10);
    predText.textColor = new Color("#8e8e93");
  }

  if (data.fromCache) {
    const c = widget.addText("离线缓存");
    c.font = Font.systemFont(10);
    c.textColor = new Color("#ff9f0a");
  }

  widget.refreshAfterDate = new Date(Date.now() + 30 * 60 * 1000);
  return widget;
}

async function main() {
  let widget;
  try {
    const data = await loadData();
    widget = buildWidget(data);
  } catch (e) {
    widget = new ListWidget();
    widget.setPadding(12, 14, 12, 14);
    widget.backgroundColor = new Color("#1c1c1e");
    const t1 = widget.addText(province + "油价");
    t1.font = Font.boldSystemFont(14);
    t1.textColor = Color.white();
    widget.addSpacer(8);
    const t2 = widget.addText("获取失败, 点一下重试");
    t2.font = Font.systemFont(13);
    t2.textColor = new Color("#ff453a");
  }
  if (typeof config !== "undefined" && config.runsInApp) {
    await widget.presentSmall();
  } else {
    Script.setWidget(widget);
  }
  Script.complete();
}

await main();
