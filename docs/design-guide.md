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

## Built-in plugins

Open a file and click **Plugins** next to Present, or press **Shift P**. Search by name or use the four categories. Choose a tool, then use the back arrow to return to the catalog. No installation is needed. A useful first exercise is to insert a sign-in wireframe, select its button, add a Pulse animation and use Present to see the result.

| Tool | How to use it |
| --- | --- |
| Wireframe Designer | Choose a sign-in screen, dashboard, product listing, profile or landing page. Set the frame size, adjust labels and insert a frame of editable layers. Works without AI. |
| AI Designer | Describe one screen or attach a screenshot. Choose Wireframe or UI design, then generate and review a draft. Insert it beside the existing frames. Images and icons may become simple shapes. |
| HTML to Design | Paste a snippet or try the example. Preview common inline styles and insert editable shapes and text. Scripts and stylesheets are ignored and images become placeholders. Import works locally with pasted markup. |
| Motion | Select a layer, use a preset or edit keyframes, then preview and export. See below. |
| Icons | Search the bundled Lucide library, choose a size and color, then insert an editable vector icon. |
| Photos | Use a sample photo or open a search on Unsplash or Freepik. Download a photo you have permission to use and import it. Check the provider's usage and attribution requirements. |
| Illustrations | Recolor an original scene and insert it. Ungroup to edit individual parts. |
| Lorem Ipsum | Insert placeholder text or replace the selected text. |
| Remove background | Select an image or upload one. Adjust color tolerance, then use Erase and Restore to refine the cutout. Works best with plain backgrounds. The local PNG output is limited to 4 megapixels. |
| Mockup Studio | Select a screen and place it in a phone, laptop or browser mockup. |
| Skew | Select artwork and preview a horizontal or vertical slant. Reset restores the original axes. |
| Color overlay | Pick a color and strength. Reset clears the tint. |
| Autoflow | Choose origin and destination layers. The arrow updates when either moves. Configure clickable destinations separately in Prototype. |
| Style presets | Select one or more layers and preview a preset before applying it. |
| Styler | Name a selected layer's style. Apply it to other layers or update the matching unlocked layers in the file. Replace a color across a page in one operation. |
| Contrast | Check two solid colors and apply a suggested readable foreground. Ratios follow [WCAG contrast criteria](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html). Check images and transparency separately. |

## Animation and AI

1. In **Motion**, choose the frame or page to preview and the layer to animate. Page duration ranges from 0.5 to 12 seconds.
2. Move the playhead and change position, rotation, opacity or scale to set a keyframe. Choose easing for the movement into that keyframe. Use up to 80 keys per layer. **Generate with AI** can suggest keyframes for a text instruction. Review them before applying. **Present** plays saved motion during the prototype.
3. Export locally as silent MP4 (24 fps, up to 1,280 px on the long side), looping GIF (12 fps, 640 px) or animated SVG (1,920 px). MP4 requires H.264 encoding support in the browser. SVG preserves vector shapes and embeds rasterized text and photos.

AI requires a signed-in account with file access and email verification where enabled. Choose DeepSeek Flash or OpenAI. Generate sends the prompt and, in AI Designer, an optional attached screenshot. Avoid confidential data. Each generation may incur provider charges. Review the preview and insert or apply it explicitly. The [AI setup guide](design-ai.md) covers processing and usage limits.

LeadsSync does not import or export Figma files. For storage, permissions and deployment details see the [Design service](design.md).
