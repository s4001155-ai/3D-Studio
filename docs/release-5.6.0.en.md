# 3D Studio 5.6.0 — Two editor modes and local text-to-3D

Start with a few shapes in **Simple** mode, then switch to **Full** to dial in the dimensions. Your selection and camera stay in place, so you can keep working on the same part.

[Download for Windows x64](https://github.com/s4001155-ai/3D-Studio/releases/download/v5.6.0/3D-Studio-Setup-5.6.0-Windows-x64.exe) · [Try the Volna radio project](https://github.com/s4001155-ai/3D-Studio/releases/download/v5.6.0/Volna.3dstudio) · [Installer SHA-256](https://github.com/s4001155-ai/3D-Studio/releases/download/v5.6.0/3D-Studio-Setup-5.6.0-Windows-x64.exe.sha256)

## What's new since 5.5.0

### Two ways to work on the same model

**Simple** gives you more room to work. Pick one of six shapes on the left, then use the bottom toolbar to change its color, rotate it, make a copy, or delete it.

![The Volna radio in Simple mode](https://raw.githubusercontent.com/s4001155-ai/3D-Studio/v5.6.0/docs/images/studio-simple.png)

**Full** puts your parts list on the left and precise controls for size, position, and rotation on the right. Use the switch at the top to change modes. The editor remembers your mode and theme the next time you open it.

![Full mode with the dark theme and the radio case selected](https://raw.githubusercontent.com/s4001155-ai/3D-Studio/v5.6.0/docs/images/studio-full.png)

Click the project name to open **Classic layout**, download the project file, or save a **PNG snapshot**.

### Generate editable parts from a description

Open the project menu and choose **Generate from text**. Try this prompt.

> Build a snowman from two spheres. Make the bottom sphere 30 mm in diameter and the head 20 mm. Center the head on top of the bottom sphere.

Preview the result before adding it to your scene. You can move, resize, or recolor each part separately. The generator supports simple models with up to eight parts. There's also a cable holder template with adjustable cable diameter, clearance, and slot count.

Text generation runs locally and requires [Ollama](https://ollama.com/download/windows) and the **qwen3:4b-instruct** model. Install Ollama separately, then run `ollama pull qwen3:4b-instruct` in PowerShell. Manual modeling and export work offline without either download.

### Fixes for printing and project files

- Mirrored parts now export with outward-facing triangles in binary STL files, so slicers can identify the solid correctly.
- Rings keep their orientation when you reopen a project.
- You can recolor a mirrored copy or an individual part in an array without changing the original.
- Undo now restores names and colors. Both new layouts also support redo.
- Project thumbnails refresh after autosave. The importer checks geometry and material references, and a failed library read no longer lets an empty list overwrite your projects.

## Try it with the Volna radio

Download **Volna.3dstudio** and choose **Import project file** on the start screen. Select the radio case, change its color, then switch to Full mode to inspect its dimensions. The sample has six editable groups and is designed for exploring the editor.

Back up important projects before upgrading. The Windows x64 installer is unsigned. Check your STL in a slicer before printing.

[Full changelog](https://github.com/s4001155-ai/3D-Studio/compare/v5.5.0...v5.6.0) · [Report a bug or suggest a feature](https://github.com/s4001155-ai/3D-Studio/issues)
