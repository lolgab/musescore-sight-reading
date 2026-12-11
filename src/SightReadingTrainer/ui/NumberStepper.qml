// Integer stepper: [−] value [+]. Mirrors the parts of
// IncrementalPropertyControl's interface the trainer uses.
import QtQuick
import QtQuick.Layouts
import Muse.Ui
import Muse.UiComponents

RowLayout {
    id: root

    property real currentValue: 0
    property real minValue: 0
    property real maxValue: 100
    property real step: 1
    property string measureUnitsSymbol: ""

    signal valueEdited(var newValue)
    signal valueEditingFinished(var newValue)

    spacing: 4

    function change(delta) {
        var v = Math.max(minValue, Math.min(maxValue, currentValue + delta));
        if (v !== currentValue) {
            valueEdited(v);
            valueEditingFinished(v);
        }
    }

    FlatButton {
        text: "−"
        // FlatButton's own minimum is much wider than a sign
        Layout.preferredWidth: 30
        Layout.maximumWidth: 30
        minWidth: 28
        enabled: root.enabled && root.currentValue > root.minValue
        onClicked: root.change(-root.step)
    }
    StyledTextLabel {
        Layout.minimumWidth: 52
        horizontalAlignment: Text.AlignHCenter
        text: root.currentValue + (root.measureUnitsSymbol ? " " + root.measureUnitsSymbol : "")
    }
    FlatButton {
        text: "+"
        Layout.preferredWidth: 30
        Layout.maximumWidth: 30
        minWidth: 28
        enabled: root.enabled && root.currentValue < root.maxValue
        onClicked: root.change(root.step)
    }
}
