// 油价桌面小组件 - Scriptable 用
// 数据源: https://m.wannianli.tianqi.com/jisuanqi/youjia
// 用法:
//  1. iPhone 装 Scriptable App (App Store 免费)
//  2. 在 Scriptable 里点 + 新建脚本, 把这个文件全部内容粘贴进去, 保存, 名字随便, 比如 “油价”
//  3. 长按桌面 -> 添加小组件 -> 选 Scriptable -> 选小号或中号 -> 点小组件选刚才保存的脚本
//  4. 长按小组件 -> 编辑小组件 -> 参数里填省份, 比如 “广东”, 不填默认广东
//     也可以填 “广东,92” 这种, 第二个是你要突出的油种, 92 / 95 / 98 / 0
// 小组件会由系统定时刷新, 点一下小组件也会刷新
//
// ===== 在这里改默认设置 =====
const DEFAULT_PROVINCE = "广东";
const DEFAULT_FUEL = "92";
// ============================

const URL = "https://m.wannianli.tianqi.com/jisuanqi/youjia";

// 参数: 小组件设置里的参数, 比如 “广东” 或 “广东,92”
let province = DEFAULT_PROVINCE;
let fuel = DEFAULT_FUEL;
try {
  const p = (typeof args !== "undefined" && args.widgetParameter) ? String(args.widgetParameter).trim() : "";
  if (p) {
    const parts = p.split(/[,，、\s]+/).filter(Boolean);
    if (parts[0]) province = parts[0];
    if (parts[1]) fuel = parts[1];
  }
} catch (e) {}

const FUEL_NAMES = { "92": "92号", "95": "95号", "98": "98号", "0": "0号柴油" };
const FUEL_LABELS = ["92号", "95号", "98号", "0号柴油"];

function parsePrices(text, prov) {
  const plain = text.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ");
  const norm = plain.replace(/\s+/g, " ");
  const esc = prov.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(esc + "\\s+(\\d+\\.\\d{2})\\s+(\\d+\\.\\d{2})\\s+(\\d+\\.\\d{2})\\s+(\\d+\\.\\d{2})");
  const m = norm.match(re);
  if (!m) return null;
  return [m[1], m[2], m[3], m[4]];
}

function parseUpdateTime(text) {
  const m = text.match(/汽油柴油价格表最新时间[：:]\s*([0-9-]+\s*[0-9:]+)/);
  if (m) {
    // 2026-12-02 01:00 -> 12-02 01:00
    return m[1].replace(/^\d{4}-/, "");
  }
  return "";
}

async function fetchPrices() {
  const req = new Request(URL);
  req.headers = { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" };
  req.timeoutInterval = 15;
  const html = await req.loadString();
  const prices = parsePrices(html, province);
  if (!prices) throw new Error("parse failed");
  return { prices, updateTime: parseUpdateTime(html) };
}

async function loadData() {
  const fm = FileManager.local();
  const cachePath = fm.joinPath(fm.cacheDirectory(), "oil-price-" + province + ".json");
  try {
    const data = await fetchPrices();
    try { fm.writeString(cachePath, JSON.stringify({ ...data, savedAt: new Date().toISOString() })); } catch (e) {}
    return { ...data, fromCache: false };
  } catch (e) {
    try {
      if (fm.fileExists(cachePath)) {
        const cached = JSON.parse(fm.readString(cachePath));
        return { prices: cached.prices, updateTime: cached.updateTime || "", fromCache: true };
      }
    } catch (e2) {}
    throw e;
  }
}

function buildWidget(data) {
  const widget = new ListWidget();
  widget.setPadding(12, 14, 12, 14);
  const gradient = new LinearGradient();
  gradient.locations = [0, 1];
  gradient.colors = [new Color("#1c1c1e"), new Color("#2c2c2e")];
  widget.backgroundGradient = gradient;

  const fuelIdx = { "92": 0, "95": 1, "98": 2, "0": 3 }[String(fuel)] ?? 0;
  const mainPrice = data.prices[fuelIdx];
  const mainLabel = FUEL_NAMES[String(fuel)] || "92号";

  // 顶部: 省份 + 更新时间
  const top = widget.addStack();
  top.layoutHorizontally();
  const title = top.addText(province + "油价");
  title.font = Font.boldSystemFont(14);
  title.textColor = Color.white();
  top.addSpacer();
  const timeText = top.addText(data.updateTime ? "更新 " + data.updateTime : "");
  timeText.font = Font.systemFont(11);
  timeText.textColor = new Color("#a1a1a6");
  widget.addSpacer(6);

  // 主价格: 大字
  const main = widget.addStack();
  main.layoutHorizontally();
  main.centerAlignContent();
  const priceText = main.addText("¥" + mainPrice);
  priceText.font = Font.boldSystemFont(32);
  priceText.textColor = Color.white();
  const unit = main.addText(" /升 · " + mainLabel + "汽油");
  unit.font = Font.systemFont(12);
  unit.textColor = new Color("#d1d1d6");
  widget.addSpacer(8);

  // 四种油价一行 / 两行
  const isMedium = (typeof config !== "undefined" && config.widgetFamily === "medium") || (typeof config !== "undefined" && config.widgetFamily === "large");
  if (isMedium) {
    const row = widget.addStack();
    row.layoutHorizontally();
    row.spacing = 10;
    for (let i = 0; i < 4; i++) {
      const col = row.addStack();
      col.layoutVertically();
      col.centerAlignContent();
      const lab = col.addText(FUEL_LABELS[i]);
      lab.font = Font.systemFont(11);
      lab.textColor = new Color("#a1a1a6");
      lab.centerAlignText();
      const val = col.addText(data.prices[i]);
      val.font = Font.boldSystemFont(15);
      val.textColor = i === fuelIdx ? new Color("#ffd60a") : Color.white();
      val.centerAlignText();
      if (i < 3) row.addSpacer();
    }
  } else {
    const row = widget.addStack();
    row.layoutHorizontally();
    row.spacing = 8;
    for (let i = 0; i < 4; i++) {
      if (i === fuelIdx) continue;
      const t = row.addText(FUEL_LABELS[i] + " " + data.prices[i]);
      t.font = Font.systemFont(11);
      t.textColor = new Color("#a1a1a6");
    }
  }

  if (data.fromCache) {
    widget.addSpacer(4);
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
