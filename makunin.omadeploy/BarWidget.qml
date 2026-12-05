import QtQuick
import QtQuick.Controls as Controls
import QtQuick.Layouts
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Commons as Commons
import qs.Ui

BarWidget {
  id: root
  moduleName: "makunin.omadeploy"
  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  property bool popupOpen: false
  readonly property bool opened: popupOpen
  property var selected: null
  property var instances: []
  property string instanceOrigin: ""
  property string page: "services"
  property var detailRows: []
  property var metrics: null
  property string detailIssue: ""
  property string action: ""
  property bool viewingLogs: false
  property string logs: ""
  property string logsIssue: ""
  property var snapshot: null
  property var pending: null
  property string issue: ""
  property string deployFeedback: ""
  property string operation: "status"
  property date updatedAt
  readonly property string helper: decodeURIComponent(Qt.resolvedUrl("dokploy.ts").toString().replace(/^file:\/\//, ""))

  function open() {
    if (popupOpen) return
    popupOpen = true
    if (!snapshot || issue !== "") loadInstances()
    Qt.callLater(() => { if (popupOpen) search.forceActiveFocus() })
  }

  function close() {
    popupOpen = false
    pending = null
    selected = null
    viewingLogs = false
    logs = ""
    logsIssue = ""
    page = "services"
    detailRows = []
    metrics = null
  }

  function run(operationName, args) {
    if (api.running) return
    operation = operationName
    api.command = ["node", helper, "--widget"].concat(args,
      instanceOrigin === "" ? [] : ["--instance=" + instanceOrigin])
    api.running = true
  }

  function loadInstances() {
    run("instances", ["instances"])
  }

  function switchInstance(origin) {
    if (!origin || origin === instanceOrigin || api.running) return
    instanceOrigin = origin
    snapshot = null
    selected = null
    pending = null
    deployFeedback = ""
    issue = ""
    page = "services"
    detailRows = []
    detailIssue = ""
    metrics = null
    viewingLogs = false
    logs = ""
    refresh()
  }

  function showDetails(kind) {
    if (api.running) return
    page = kind
    detailRows = []
    detailIssue = ""
    metrics = null
    run(kind, [kind])
  }

  function readMetrics(server) {
    if (api.running) return
    metrics = null
    detailIssue = ""
    run("metrics", ["metrics", server])
  }

  function refresh() {
    if (api.running || pending || viewingLogs) return
    run("status", ["status"])
  }

  function submitAction() {
    if (!pending || api.running || issue !== "") return
    const service = pending
    pending = null
    deployFeedback = ""
    run("action", [action, service.kind, service.id, service.appName])
  }

  function select(service) {
    selected = service
    deployFeedback = ""
  }

  function readLogs() {
    if (!viewingLogs || !selected || api.running) return
    run("logs", ["logs", selected.kind, selected.id])
  }

  function receive(output) {
    let result
    try {
      result = JSON.parse(output)
    } catch (_) {
      result = { ok: false }
    }
    if (operation === "instances") {
      if (result.ok) instances = result.instances
      Qt.callLater(root.refresh)
      return
    }
    if (["history", "servers", "metrics"].includes(operation)) {
      if (page === "services") return
      if (!result.ok) detailIssue = result.error === "denied" ? "error.denied" : "error.detail"
      else if (operation === "metrics") metrics = result.metrics
      else detailRows = operation === "history" ? result.deployments : result.servers
      return
    }
    if (operation === "action") {
      deployFeedback = result.ok ? "accepted"
        : result.error === "denied" ? "error.denied" : "error.action"
      if (result.ok) Qt.callLater(root.refresh)
      return
    }
    if (operation === "logs") {
      if (!viewingLogs) return
      logsIssue = result.ok ? "" : result.error === "denied" ? "error.denied" : "error.logs"
      if (result.ok) logs = result.logs
      return
    }
    if (result.ok) {
      snapshot = result
      instances = result.instances || []
      instanceOrigin = result.origin
      issue = ""
      updatedAt = new Date()
    } else {
      issue = ["config", "key", "denied"].includes(result.error) ? result.error : "generic"
    }
  }

  component PopupText: Text {
    textFormat: Text.PlainText
    color: Commons.Color.popups.text
    font.family: Style.font.family
    font.pixelSize: Style.font.body
  }

  Translations { id: strings; directory: Qt.resolvedUrl("i18n") }

  Component.onCompleted: loadInstances()

  Timer {
    interval: 60000
    repeat: true
    running: root.snapshot !== null || root.issue === "generic"
    onTriggered: root.refresh()
  }

  Timer {
    interval: 5000
    repeat: true
    running: root.popupOpen && root.viewingLogs && root.logsIssue === ""
    onTriggered: root.readLogs()
  }

  Process {
    id: api
    stdout: StdioCollector { id: output }
    onExited: function() { root.receive(output.text) }
  }

  WidgetButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    text: root.snapshot && root.issue === "" ? strings.t("bar")
      .arg(Commons.I18n.formatNumber(root.snapshot.done))
      .arg(Commons.I18n.formatNumber(root.snapshot.total)) : "Dokploy"
    active: root.issue === "generic" || root.issue === "denied" ||
      (root.snapshot && root.snapshot.failed > 0) === true
    tooltipText: strings.t("title")
    onPressed: function(mouseButton) {
      if (mouseButton === Qt.RightButton) {
        root.refresh()
      } else if (mouseButton === Qt.LeftButton) {
        if (root.popupOpen) root.close()
        else root.open()
      }
    }
  }

  PopupCard {
    id: popup
    anchorItem: root
    bar: root.bar
    owner: root
    open: root.popupOpen
    contentWidth: popup.fittedContentWidth(Style.space(580))
    contentHeight: popup.fittedContentHeight(content.implicitHeight)

    ColumnLayout {
      id: content
      width: parent.width
      spacing: Style.space(8)

      Shortcut {
        sequence: "Escape"
        enabled: root.popupOpen
        onActivated: root.close()
      }


      RowLayout {
        Layout.fillWidth: true
        PopupText {
          Layout.fillWidth: true
          text: strings.t("title")
          font.pixelSize: Style.font.subtitle
          font.bold: true
        }
        Button {
          text: strings.t("refresh")
          enabled: !api.running && !root.pending
          onClicked: root.refresh()
        }
        Button {
          visible: root.snapshot !== null
          text: strings.t("dashboard")
          onClicked: Qt.openUrlExternally(root.snapshot.origin)
        }
      }

      PopupText {
        Layout.fillWidth: true
        wrapMode: Text.Wrap
        visible: text !== ""
        text: root.issue ? strings.t("error." + root.issue)
          : api.running ? strings.t("checking")
          : root.snapshot ? strings.t("updated").arg(Qt.locale(Commons.I18n.formatLocale)
            .toString(root.updatedAt, "HH:mm")) : ""
      }

      PopupText {
        Layout.fillWidth: true
        wrapMode: Text.Wrap
        visible: root.snapshot !== null
        text: root.snapshot ? strings.t("summary")
          .arg(Commons.I18n.formatNumber(root.snapshot.projects))
          .arg(Commons.I18n.formatNumber(root.snapshot.done))
          .arg(Commons.I18n.formatNumber(root.snapshot.total))
          .arg(Commons.I18n.formatNumber(root.snapshot.running))
          .arg(Commons.I18n.formatNumber(root.snapshot.failed)) : ""
      }

      RowLayout {
        Layout.fillWidth: true
        visible: !root.viewingLogs
        Controls.ComboBox {
          Layout.fillWidth: true
          visible: root.instances.length > 1
          enabled: !api.running && !root.pending
          model: root.instances
          currentIndex: Math.max(0, root.instances.indexOf(root.instanceOrigin))
          onActivated: function(index) { root.switchInstance(root.instances[index]) }
        }
        Button {
          visible: root.page !== "services"
          text: strings.t("back")
          onClicked: root.page = "services"
        }
        Button {
          visible: root.snapshot !== null
          enabled: !api.running && !root.pending && root.issue === ""
          text: strings.t("history")
          selected: root.page === "history"
          onClicked: root.showDetails("history")
        }
        Button {
          visible: root.snapshot !== null
          enabled: !api.running && !root.pending && root.issue === ""
          text: strings.t("servers")
          selected: root.page === "servers"
          onClicked: root.showDetails("servers")
        }
      }

      PopupText {
        Layout.fillWidth: true
        visible: root.page !== "services" && (root.detailIssue !== "" || (!api.running && details.count === 0))
        text: root.detailIssue ? strings.t(root.detailIssue) : strings.t("details.empty")
        wrapMode: Text.Wrap
      }

      ListView {
        id: details
        visible: root.page !== "services"
        Layout.fillWidth: true
        Layout.preferredHeight: Math.min(count, 6) * Style.space(45)
        model: root.detailRows
        clip: true
        Controls.ScrollBar.vertical: Controls.ScrollBar {}
        delegate: RowLayout {
          required property var modelData
          width: details.width - Style.space(12)
          height: Style.space(45)
          ColumnLayout {
            Layout.fillWidth: true
            PopupText {
              Layout.fillWidth: true
              elide: Text.ElideRight
              font.bold: true
              text: modelData.service || modelData.name || modelData.title
            }
            PopupText {
              Layout.fillWidth: true
              elide: Text.ElideRight
              text: root.page === "history"
                ? [strings.t("status." + modelData.status), modelData.createdAt
                  ? Qt.locale(Commons.I18n.formatLocale).toString(new Date(modelData.createdAt), "yyyy-MM-dd HH:mm") : ""]
                  .filter(Boolean).join(" · ")
                : strings.t(["active", "inactive"].includes(modelData.status) ? "server." + modelData.status : "status.unknown")
            }
          }
          Button {
            visible: root.page === "servers" && modelData.monitored === true
            enabled: !api.running
            text: strings.t("metrics")
            onClicked: root.readMetrics(modelData.id)
          }
        }
      }

      PopupText {
        Layout.fillWidth: true
        wrapMode: Text.Wrap
        visible: root.page === "servers" && root.metrics !== null
        text: {
          if (!root.metrics) return ""
          const values = [root.metrics.cpu, root.metrics.memory, root.metrics.disk].map(
            value => value === null ? "—" : Commons.I18n.formatNumber(value, 1) + "%")
          return strings.t("metric.summary").arg(values[0]).arg(values[1]).arg(values[2])
            .arg(root.metrics.receive || "—").arg(root.metrics.transmit || "—")
        }
      }

      Controls.TextField {
        id: search
        Layout.fillWidth: true
        visible: root.snapshot !== null && !root.viewingLogs && root.page === "services"
        onTextChanged: {
          root.selected = null
          root.pending = null
        }
        onAccepted: { if (services.count > 0) root.select(services.model[0]) }
        placeholderText: strings.t("search")
        font.family: Style.font.family
        font.pixelSize: Style.font.body
        color: Commons.Color.popups.text
        placeholderTextColor: Commons.Color.popups.text
        background: Rectangle {
          color: "transparent"
          border.color: Commons.Color.popups.text
          radius: Style.space(4)
        }
      }

      ListView {
        Layout.fillWidth: true
        visible: !root.viewingLogs && root.page === "services"
        Layout.preferredHeight: Math.min(count, 7) * Style.space(45)
        clip: true
        model: {
          if (!root.snapshot) return []
          const query = search.text.trim().toLowerCase()
          return root.snapshot.services.filter(service =>
            [service.name, service.project, service.environment].some(
              value => value.toLowerCase().includes(query)))
        }
        id: services
        Controls.ScrollBar.vertical: Controls.ScrollBar {}
        delegate: RowLayout {
          required property var modelData
          width: services.width - Style.space(12)
          height: Style.space(45)
          ColumnLayout {
            Layout.fillWidth: true
            spacing: 0
            PopupText {
              Layout.fillWidth: true
              elide: Text.ElideRight
              text: modelData.name || modelData.kind
              font.bold: true
            }
            PopupText {
              Layout.fillWidth: true
              elide: Text.ElideRight
              text: [modelData.project, modelData.environment, strings.t("status." + modelData.status)]
                .filter(Boolean).join(" / ")
            }
          }
          Button {
            enabled: !root.pending
            selected: root.selected !== null && root.selected.id === modelData.id &&
              root.selected.kind === modelData.kind && root.selected.id !== ""
            text: strings.t("actions")
            onClicked: root.select(modelData)
          }
        }
      }

      PopupText {
        visible: !root.viewingLogs && root.page === "services" && root.snapshot !== null && services.count === 0
        text: strings.t("none")
      }

      PopupText {
        visible: !root.viewingLogs && root.page === "services" && root.snapshot !== null && root.snapshot.total > root.snapshot.services.length
        text: strings.t("limited")
      }

      PopupText {
        Layout.fillWidth: true
        elide: Text.ElideRight
        visible: root.selected !== null && root.page === "services"
        font.bold: true
        text: root.selected ? [root.selected.project, root.selected.environment,
          root.selected.name || root.selected.id].filter(Boolean).join(" / ") : ""
      }

      RowLayout {
        visible: root.selected !== null && !root.pending && !root.viewingLogs && root.page === "services"
        Repeater {
          model: root.selected && root.selected.deployable
            ? (root.selected.kind === "application" && root.selected.appName
              ? ["deploy", "restart", "start", "stop"] : ["deploy", "start", "stop"]) : []
          Button {
            required property string modelData
            enabled: !api.running && root.issue === ""
            text: strings.t(modelData)
            onClicked: {
              root.deployFeedback = ""
              root.action = modelData
              root.pending = root.selected
            }
          }
        }
        Button {
          visible: root.selected !== null && root.selected.kind === "application" && root.selected.id !== ""
          enabled: !api.running
          text: strings.t("logs")
          onClicked: {
            root.viewingLogs = true
            root.logsIssue = ""
            root.readLogs()
          }
        }
      }

      RowLayout {
        visible: root.viewingLogs
        Button {
          text: strings.t("back")
          onClicked: {
            root.viewingLogs = false
            root.logs = ""
            root.logsIssue = ""
          }
        }
        Button {
          text: strings.t("refresh")
          enabled: !api.running
          onClicked: root.readLogs()
        }
        PopupText {
          Layout.fillWidth: true
          wrapMode: Text.Wrap
          text: root.logsIssue ? strings.t(root.logsIssue) : strings.t("logs.live")
        }
      }

      Controls.ScrollView {
        visible: root.viewingLogs
        Layout.fillWidth: true
        Layout.preferredHeight: Math.min(Style.space(280), Math.max(Style.space(100), popup.availableCardHeight / 2))
        clip: true
        Controls.TextArea {
          readOnly: true
          selectByMouse: true
          textFormat: TextEdit.PlainText
          text: root.logs || (api.running ? "" : strings.t("logs.empty"))
          wrapMode: TextEdit.Wrap
          font.family: Style.font.family
          font.pixelSize: Style.font.body
          color: Commons.Color.popups.text
          background: null
        }
      }

      PopupText {
        Layout.fillWidth: true
        wrapMode: Text.Wrap
        visible: root.deployFeedback !== "" && !root.viewingLogs && root.page === "services"
        text: root.deployFeedback ? strings.t(root.deployFeedback) : ""
      }

      RowLayout {
        visible: root.pending !== null
        Layout.alignment: Qt.AlignRight
        Button {
          text: strings.t("cancel")
          onClicked: root.pending = null
        }
        Button {
          text: root.pending ? strings.t("confirm." + root.action) : ""
          onClicked: root.submitAction()
        }
      }
    }
  }
}
