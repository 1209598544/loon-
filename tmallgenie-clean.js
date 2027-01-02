// 天猫精灵首页净化：按开关过滤横幅/权益/会员等营销模块
var opts = { hide_banner: true, hide_rights: true, hide_member: false };
try {
  var a = (typeof $argument !== "undefined") ? $argument : null;
  if (a && typeof a === "object") {
    ["hide_banner","hide_rights","hide_member"].forEach(function(k){
      if (typeof a[k] === "boolean") opts[k] = a[k];
      if (typeof a[k] === "string") opts[k] = a[k] !== "false";
    });
  }
} catch (e) {}

var keywords = [];
if (opts.hide_banner) keywords = keywords.concat(["banner","横幅","活动","大礼包","畅听","新人福利","超级会员新人"]);
if (opts.hide_rights) keywords = keywords.concat(["权益"]);
if (opts.hide_member) keywords = keywords.concat(["会员"]);

function hit(obj) {
  if (!obj || typeof obj !== "object") return false;
  var fields = ["name","title","type","bizType","moduleType","tabName","text","desc","description"];
  for (var i = 0; i < fields.length; i++) {
    var v = obj[fields[i]];
    if (typeof v === "string") {
      var low = v.toLowerCase();
      for (var j = 0; j < keywords.length; j++) {
        if (low.indexOf(keywords[j].toLowerCase()) !== -1) return true;
      }
    }
  }
  return false;
}

function walk(node) {
  if (Array.isArray(node)) {
    return node.filter(function(item){ return !hit(item); }).map(walk);
  }
  if (node && typeof node === "object") {
    var out = {};
    Object.keys(node).forEach(function(k){ out[k] = walk(node[k]); });
    return out;
  }
  return node;
}

try {
  var body = $response.body;
  var json = JSON.parse(body);
  $done({ body: JSON.stringify(walk(json)) });
} catch (e) {
  $done({});
}
