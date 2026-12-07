.pragma library

// Process-wide settings shared by every QML file that imports this module
// (a ".pragma library" is one instance per engine). The smoke tests use it
// to give the plugin its own preferences, so a test run never reads or
// overwrites the user's practice settings and statistics.

var category = "SightReadingTrainer";

function settingsCategory() {
    return category;
}

function setSettingsCategory(name) {
    category = name;
}
