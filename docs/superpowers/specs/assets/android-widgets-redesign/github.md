repo: knownexus/NexusMD
branch: master
path: apps/app/android

## Last sync
date: 2026-12-01T11:13:14Z

### Updated in this project
- Recreated the four Android home-screen widgets (compact, list, large; light and dark)
- Recreated and redesigned the widget settings screen (3a)
- Proposed redesign: bigger rows, inline task completion, quick-add, status colors

## Screen map
| Screen | Repo files |
|---|---|
| Home Screen Widgets.dc.html (1a current) | apps/app/android/app/src/main/java/com/knownexus/nexus/NexusWidgetProvider.java, TasksWidgetProvider.java, NotesWidgetProvider.java, GitWidgetProvider.java, LinksWidgetProvider.java, WidgetConfig.java, res/layout/widget_list.xml, res/layout/widget_compact.xml, res/drawable/widget_bg.xml, res/values*/widget_colors.xml, apps/app/src/home-screen-widgets.js |
| Home Screen Widgets.dc.html (2a proposed) | same, plus packages/ui/src/styles/base.css (accent/status colors) |
| Home Screen Widgets.dc.html (3a settings) | apps/app/android/app/src/main/java/com/knownexus/nexus/WidgetConfigActivity.java, WidgetConfig.java, AndroidManifest.xml (Theme.Material.Light.Dialog), packages/ui/src/styles/base.css |
