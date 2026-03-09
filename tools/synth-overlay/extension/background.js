var SUPPORTED_ORIGINS = [
  "https://polymarket.com/"
];

var API_BASE = "http://127.0.0.1:8765";
var ALARM_NAME = "synth-edge-check";
var ALARM_PERIOD_MINUTES = 1;

function isSupportedUrl(url) {
  for (var i = 0; i < SUPPORTED_ORIGINS.length; i++) {
    if (url.indexOf(SUPPORTED_ORIGINS[i]) === 0) return true;
  }
  return false;
}

function ensureAlarm() {
  chrome.alarms.get(ALARM_NAME, function (existing) {
    if (!existing) chrome.alarms.create(ALARM_NAME, { periodInMinutes: ALARM_PERIOD_MINUTES });
  });
}

chrome.runtime.onInstalled.addListener(function () {
  if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  }
  ensureAlarm();
});

chrome.runtime.onStartup.addListener(ensureAlarm);

chrome.alarms.onAlarm.addListener(function (alarm) {
  if (alarm && alarm.name === ALARM_NAME) {
    checkMonitoredMarkets();
  }
});

function checkMonitoredMarkets() {
  chrome.storage.local.get(
    { edgeAlertThreshold: 2, monitoredSlugs: [], lastNotifiedAbove: {} },
    function (stored) {
      var threshold = Number(stored.edgeAlertThreshold) || 2;
      var slugs = Array.isArray(stored.monitoredSlugs) ? stored.monitoredSlugs : [];
      var lastNotifiedAbove = stored.lastNotifiedAbove || {};
      if (slugs.length === 0) return;

      slugs.forEach(function (slug) {
        fetch(API_BASE + "/api/edge?slug=" + encodeURIComponent(slug))
          .then(function (res) { return res.ok ? res.json() : null; })
          .then(function (data) {
            if (!data || data.error != null) return;
            var edgePct = data.edge_pct;
            if (edgePct == null) return;
            var absEdge = Math.abs(edgePct);
            var wasAbove = !!lastNotifiedAbove[slug];
            if (absEdge >= threshold) {
              if (!wasAbove) {
                showEdgeNotification(data, edgePct);
                lastNotifiedAbove[slug] = true;
                chrome.storage.local.set({ lastNotifiedAbove: lastNotifiedAbove });
              }
            } else {
              if (wasAbove) {
                delete lastNotifiedAbove[slug];
                chrome.storage.local.set({ lastNotifiedAbove: lastNotifiedAbove });
              }
            }
          })
          .catch(function () {});
      });
    }
  );
}

function showEdgeNotification(data, edgePct) {
  var asset = data.asset || "Market";
  var signal = data.signal || (edgePct >= 0 ? "underpriced" : "overpriced");
  var edgeStr = (edgePct >= 0 ? "+" : "") + edgePct + "%";
  var slug = data.slug || "";
  var title = "Synth Edge Alert";
  var message = asset + " · edge " + edgeStr + " · " + signal;

  chrome.notifications.create("edge-" + (slug || "unknown"), {
    type: "basic",
    title: title,
    message: message,
    priority: 1
  });
}

chrome.notifications.onClicked.addListener(function (notificationId) {
  if (notificationId.indexOf("edge-") === 0) {
    var slug = notificationId.slice("edge-".length);
    if (slug) {
      chrome.tabs.create({ url: "https://polymarket.com/event/" + slug });
    }
  }
});

chrome.tabs.onUpdated.addListener(function (tabId, info, tab) {
  if (!chrome.sidePanel) return;
  if (info.status === "complete" || info.url) {
    var url = tab && tab.url ? tab.url : "";
    chrome.sidePanel.setOptions({
      tabId: tabId,
      path: "sidepanel.html",
      enabled: isSupportedUrl(url)
    });
  }
});
