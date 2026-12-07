// Single-line text field. Muse.UiComponents' TextInputField crashes when the
// plugin is created headless (smoke tests), so this is a plain TextInput
// styled with the MuseScore theme. Mirrors the parts of TextInputField's
// interface the trainer uses.
import QtQuick
import Muse.Ui

Rectangle {
    id: root

    property string currentText: ""
    property string hint: ""

    signal textChanged(var newTextValue)
    signal accepted()

    implicitHeight: 30
    implicitWidth: 160
    radius: 3
    color: ui.theme.textFieldColor
    border.width: 1
    border.color: input.activeFocus ? ui.theme.accentColor : ui.theme.strokeColor

    TextInput {
        id: input
        anchors.fill: parent
        anchors.leftMargin: 8
        anchors.rightMargin: 8
        verticalAlignment: TextInput.AlignVCenter
        clip: true
        text: root.currentText
        font: ui.theme.bodyFont
        color: ui.theme.fontPrimaryColor
        selectByMouse: true
        maximumLength: 60
        onTextEdited: root.textChanged(text)
        onAccepted: root.accepted()
    }

    Text {
        anchors.fill: input
        verticalAlignment: Text.AlignVCenter
        visible: input.text.length === 0 && !input.activeFocus
        text: root.hint
        font: ui.theme.bodyFont
        color: ui.theme.fontSecondaryColor
    }
}
