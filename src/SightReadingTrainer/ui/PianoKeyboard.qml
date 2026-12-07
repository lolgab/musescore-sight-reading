// One-octave clickable piano keyboard. Emits the pitch class (0 = C).
import QtQuick
import Muse.Ui

Item {
    id: root

    signal keyClicked(int pitchClass)

    property var labels: ["C", "D", "E", "F", "G", "A", "B"]
    property int flashPitchClass: -1
    property color flashColor: "#1a9e3f"

    readonly property var whitePcs: [0, 2, 4, 5, 7, 9, 11]
    readonly property var blackKeys: [{ pc: 1, after: 0 }, { pc: 3, after: 1 }, { pc: 6, after: 3 }, { pc: 8, after: 4 }, { pc: 10, after: 5 }]
    readonly property real whiteWidth: width / 7

    implicitHeight: 96

    Row {
        anchors.fill: parent
        Repeater {
            model: 7
            Rectangle {
                width: root.whiteWidth
                height: root.height
                color: root.flashPitchClass === root.whitePcs[index] ? root.flashColor : (whiteArea.pressed ? "#d8d8d8" : "#fafafa")
                border.color: "#555555"
                border.width: 1
                radius: 2
                Text {
                    anchors.bottom: parent.bottom
                    anchors.bottomMargin: 6
                    anchors.horizontalCenter: parent.horizontalCenter
                    text: root.labels[index]
                    color: "#333333"
                    font.pixelSize: 13
                }
                MouseArea {
                    id: whiteArea
                    anchors.fill: parent
                    onClicked: root.keyClicked(root.whitePcs[index])
                }
            }
        }
    }

    Repeater {
        model: root.blackKeys
        Rectangle {
            x: (modelData.after + 1) * root.whiteWidth - width / 2
            y: 0
            z: 2
            width: root.whiteWidth * 0.6
            height: root.height * 0.6
            color: root.flashPitchClass === modelData.pc ? root.flashColor : (blackArea.pressed ? "#555555" : "#222222")
            radius: 2
            MouseArea {
                id: blackArea
                anchors.fill: parent
                onClicked: root.keyClicked(modelData.pc)
            }
        }
    }
}
