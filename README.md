# Shreya's Shrink

A simple, private tool for making files small enough to upload. It handles photos, scans, PDFs and Word/Excel/PowerPoint files. Made for Shreya. xoxo

**Everything runs in your browser.** Files are never uploaded anywhere, so it's safe for confidential documents.

## What it does

- **Compress to a size limit:** pick 100 KB, 200 KB, 500 KB, 1 MB, 2 MB, 5 MB, 10 MB, any custom size, or "no limit". The app finds the best quality that fits under it.
- **Photos** (JPG, PNG, WebP, HEIC from iPhone, GIF, BMP): quality is tuned and dimensions are reduced only if needed. Options: resize by percentage, fit within a box, or set an exact size; choose JPG, PNG or WebP; convert to black & white; set the DPI.
- **PDFs:** first shrinks the pictures inside, so text stays selectable and searchable. Pages are turned into images only if that's the only way to reach the size.
- **Word / Excel / PowerPoint** (.docx, .xlsx, .pptx, .odt, …): shrinks the embedded pictures. Text and formatting are untouched.
- **Combine into one PDF:** join phone photos of documents, scans and PDFs into one file (A4, Letter or picture size), with an optional size limit.

## Development

```bash
npm install
npm run dev
npm run build
```

Every push to `main` is deployed to GitHub Pages by `.github/workflows/deploy.yml`.
