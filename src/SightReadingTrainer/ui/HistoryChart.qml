// Accuracy-over-time line chart drawn on a Canvas.
// points: [{ accuracy: 0..1, mode: "read" | "flash" }]
import QtQuick
import Muse.Ui

Canvas {
    id: root

    property var points: []
    property color lineColor: ui.theme.accentColor
    property color gridColor: ui.theme.strokeColor
    property color textColor: ui.theme.fontSecondaryColor
    property color flashColor: "#e08a1e"

    implicitHeight: 140
    onPointsChanged: requestPaint()
    onWidthChanged: requestPaint()

    onPaint: {
        var ctx = getContext("2d");
        ctx.reset();
        var left = 34;
        var right = width - 8;
        var top = 8;
        var bottom = height - 16;
        ctx.font = "10px sans-serif";
        ctx.lineWidth = 1;
        ctx.strokeStyle = gridColor;
        ctx.fillStyle = textColor;
        for (var g = 0; g <= 4; g++) {
            var y = bottom - (bottom - top) * g / 4;
            ctx.beginPath();
            ctx.moveTo(left, y);
            ctx.lineTo(right, y);
            ctx.stroke();
            ctx.fillText((g * 25) + "%", 2, y + 3);
        }
        if (!points || points.length === 0) {
            ctx.fillText(qsTr("No sessions yet"), left + 8, (top + bottom) / 2);
            return;
        }
        var step = points.length > 1 ? (right - left) / (points.length - 1) : 0;
        ctx.strokeStyle = lineColor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (var i = 0; i < points.length; i++) {
            var px = left + step * i;
            var py = bottom - (bottom - top) * points[i].accuracy;
            if (i === 0) {
                ctx.moveTo(px, py);
            } else {
                ctx.lineTo(px, py);
            }
        }
        ctx.stroke();
        for (var j = 0; j < points.length; j++) {
            ctx.fillStyle = points[j].mode === "flash" ? flashColor : lineColor;
            ctx.beginPath();
            ctx.arc(left + step * j, bottom - (bottom - top) * points[j].accuracy, 3, 0, 2 * Math.PI);
            ctx.fill();
        }
    }
}
