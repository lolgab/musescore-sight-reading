// Clickable guitar / bass fretboard. String 1 (highest) is drawn on top, as
// in tablature. Fret 0 is the column left of the nut (open string).
import QtQuick
import Muse.Ui
import Muse.UiComponents

Item {
    id: root

    property var strings: [64, 59, 55, 50, 45, 40]  // open pitches, string 1 first
    property int frets: 15
    property var marks: []                            // [{ string, fret, color }]
    property bool interactive: true
    property int hoverString: -1
    property int hoverFret: -1

    signal fretClicked(int string, int fret, int pitch)

    readonly property real rowH: 22
    readonly property real openW: 28
    readonly property real padTop: 6
    readonly property real fretW: Math.max(10, (width - openW) / Math.max(1, frets))
    readonly property real boardH: strings.length * rowH
    readonly property var inlays: [3, 5, 7, 9, 12, 15, 17, 19]

    implicitWidth: 440
    implicitHeight: padTop + boardH + 18

    function xOf(fret) {
        return fret === 0 ? openW / 2 : openW + (fret - 0.5) * fretW;
    }

    function yOf(string) {
        return padTop + (string - 0.5) * rowH;
    }

    Rectangle {
        id: board
        x: root.openW
        y: root.padTop
        width: root.fretW * root.frets
        height: root.boardH
        color: ui.theme.backgroundSecondaryColor
        border.width: 0
    }

    // position dots
    Repeater {
        model: root.inlays
        delegate: Item {
            visible: modelData <= root.frets
            Rectangle {
                width: 8; height: 8; radius: 4
                color: ui.theme.strokeColor
                opacity: 0.6
                x: root.xOf(modelData) - 4
                y: modelData === 12 ? root.padTop + root.boardH * 0.3 - 4 : root.padTop + root.boardH / 2 - 4
            }
            Rectangle {
                visible: modelData === 12
                width: 8; height: 8; radius: 4
                color: ui.theme.strokeColor
                opacity: 0.6
                x: root.xOf(modelData) - 4
                y: root.padTop + root.boardH * 0.7 - 4
            }
            StyledTextLabel {
                x: root.xOf(modelData) - width / 2
                y: root.padTop + root.boardH + 2
                text: modelData
                font: ui.theme.tabFont
                color: ui.theme.fontSecondaryColor
            }
        }
    }

    // nut and fret wires
    Repeater {
        model: root.frets + 1
        delegate: Rectangle {
            x: root.openW + index * root.fretW - (index === 0 ? 2 : 0.5)
            y: root.padTop
            width: index === 0 ? 4 : 1
            height: root.boardH
            color: index === 0 ? ui.theme.fontPrimaryColor : ui.theme.strokeColor
        }
    }

    // strings, thicker towards the bass
    Repeater {
        model: root.strings.length
        delegate: Rectangle {
            x: 4
            y: root.yOf(index + 1) - height / 2
            width: root.openW + root.fretW * root.frets - 4
            height: 1 + index * 0.35
            color: ui.theme.fontPrimaryColor
            opacity: 0.75
        }
    }

    // marks (answers, feedback)
    Repeater {
        model: root.marks
        delegate: Rectangle {
            width: 16; height: 16; radius: 8
            x: root.xOf(modelData.fret) - 8
            y: root.yOf(modelData.string) - 8
            color: modelData.color || ui.theme.accentColor
            border.width: 1
            border.color: ui.theme.backgroundPrimaryColor
        }
    }

    // hover dot
    Rectangle {
        visible: root.interactive && root.hoverString > 0
        width: 14; height: 14; radius: 7
        x: root.xOf(root.hoverFret) - 7
        y: root.yOf(root.hoverString) - 7
        color: "transparent"
        border.width: 2
        border.color: ui.theme.accentColor
    }

    MouseArea {
        anchors.fill: parent
        enabled: root.interactive
        hoverEnabled: true
        function cellAt(mx, my) {
            var s = Math.floor((my - root.padTop) / root.rowH) + 1;
            if (s < 1 || s > root.strings.length) {
                return null;
            }
            var f = mx < root.openW ? 0 : Math.floor((mx - root.openW) / root.fretW) + 1;
            if (f > root.frets) {
                return null;
            }
            return { string: s, fret: f };
        }
        onPositionChanged: function (mouse) {
            var c = cellAt(mouse.x, mouse.y);
            root.hoverString = c ? c.string : -1;
            root.hoverFret = c ? c.fret : -1;
        }
        onExited: { root.hoverString = -1; root.hoverFret = -1; }
        onClicked: function (mouse) {
            var c = cellAt(mouse.x, mouse.y);
            if (c) {
                root.fretClicked(c.string, c.fret, root.strings[c.string - 1] + c.fret);
            }
        }
    }
}
