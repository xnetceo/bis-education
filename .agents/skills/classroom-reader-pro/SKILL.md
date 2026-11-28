# Skill: Fullscreen Classroom Reader Pro (PDF.js + Annotation Canvas)
1. **Reliable PDF Rendering**: NEVER rely on raw `<iframe src="...">` for R2/Supabase PDFs (causes gray broken-document icons due to headers/CSP). Render PDFs directly onto crisp high-DPI canvases using `pdfjs-dist` via backend proxy/signed stream so every page renders reliably.
2. **Maximized Viewport**: Book pages must occupy >= 82% of screen width/height when AI sidebar is collapsed (fit-to-width / fit-to-page / 2-page spread toggle), eliminating wasted black margins.
3. **Pro Teaching Annotation Toolbar**:
   - Tools: Cursor, Highlighter (semi-transparent), Pen, Laser Pointer, Eraser, Undo, Clear Page.
   - Color Swatches: Yellow, Green, Pink, Blue, Red, Black + Stroke Width selector (S / M / L).
   - Keep annotations aligned per page number on zoom/scroll.
