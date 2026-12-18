# Design in LeadsSync

Open **Workspace → [Design](https://rust.leadstasker.online/app/design)**. For a practice run, use the [signed-out demo](https://rust.leadstasker.online/demo/app/design) in a separate browser profile. Demo work stays in the browser.

## Try a working prototype

1. Choose **New project** and name it **Digisaka Mobile**. Under **Link to project**, choose the work project if you want to limit access to its members and the Account Holder. Leaving it unlinked lets everyone in your workspace edit the designs. Choose carefully because this setting stays with the project.
2. Choose **New file**, name it **Activity flow** and choose **Mobile app**. This starter opens with two editable phone screens.
3. Select **Present**, then click **View workout**. The second screen opens. Choose **Done** to return.
4. Close the preview. Select **Details button** in Layers, change its fill or corner radius in Design and try the preview again. Wait for **Saved** before closing the tab.

## Organize a real project

Use one design project for a product or team. Make a file per flow, such as **Sign in** or **Password recovery**. Inside the file, put related screens on one page and use a frame for each state, such as **Enter email**, **Link sent** and **Expired link**. Give layers meaningful names so teammates can find them in Layers.

Search the library, sort by name or last edit, and star frequent projects and files. Stars and view preferences stay in your browser. Duplicate a file to explore an alternative. Archive work to remove it from the active list. To bring back an archived file, restore its project first. Archives still count toward [workspace limits](design.md#limits-and-retention).

## Draw and reuse an interface

Start with **Blank canvas** or an editable **Mobile app**, **Dashboard** or **Landing page**. Choose a frame preset in the right panel or draw one with **F**. Draw a rectangle, add text or paste an image. Drag to reposition layers, resize with the handles and use the Design panel to enter exact measurements. Hold **Alt** while dragging to bypass snapping.

Select related layers and press **Shift A** to arrange them in a frame. Adjust the direction, padding, spacing and alignment. For a repeated control, group its parts and choose **Create component**. Insert an instance from Assets. Edit the original to update linked instances or detach a copy to customize it independently.

Select a layer, open **Prototype** and choose a destination frame on the same page. Start **Present** to test the connection. To make a return path, link a control on the destination screen back to the first frame.

| Action | Shortcut |
| --- | --- |
| Move or pan | V or hold Space and drag |
| Fit page or selection | Shift 1 or Shift 2 |
| Frame, rectangle, ellipse | F, R, O |
| Line or arrow | L or Shift L |
| Text or comment | T or C |
| Select multiple layers | Shift-click |
| Group or ungroup | Ctrl G or Ctrl Shift G |
| Duplicate | Ctrl D |
| Create component | Ctrl Alt K |
| Undo or redo | Ctrl Z or Ctrl Shift Z |

On Mac use Command in place of Ctrl. On narrow screens open the floating Layers or Properties buttons for the side panels.

## Collaborate and review

- **Team editing**. Use **Copy team link** to send the file to teammates with access. The editor autosaves and checks for updates every few seconds. Different layer properties merge independently. If two people edit the same property, a single value wins. If a save fails, keep the tab open and retry before leaving.
- **Comments**. Press **C**, select a point and post a note. Use Comments to find feedback, resolve it or reopen it.
- **Export**. Select a layer or frame and choose **Export PNG**. Clear your selection to export the page's visible artwork. Use a smaller scale or a single frame for very large exports.
- **Dex review**. In a Dex module, open **UI & flow** and use **From Design** in a design or revision form. Choose a file and frame or page, check the preview and attach the PNG. Saving the review copies that image into Dex. Anyone who can view the review can see the snapshot. Later edits do not change the snapshot or grant reviewers editor access. Attach a new snapshot for the next revision.

This editor uses LeadsSync documents and PNG export. It does not import or export Figma files. For storage, permissions and deployment details see the [Design service](design.md).
