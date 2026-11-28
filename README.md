# Shreya's Shrink

Shrink photos, PDFs and Word files to any size. Made for Shreya, my lil sister. xoxo

**Everything runs in your browser.** Files are never uploaded anywhere, so it's safe for confidential documents.

## What it does

- **Compress to a size limit:** pick 100 KB, 200 KB, 500 KB, 1 MB, 2 MB, 5 MB, 10 MB, any custom size, or "no limit". The app finds the best quality that fits under it.
- **Photos** (JPG, PNG, WebP, HEIC from iPhone, GIF, BMP): quality is tuned and dimensions are reduced only if needed. Options: resize by percentage, fit within a box, or set an exact size; choose JPG, PNG or WebP; convert to black & white; set the DPI.
- **PDFs:** first shrinks the pictures inside, so text stays selectable and searchable. Pages are turned into images only if that's the only way to reach the size.
- **Word / Excel / PowerPoint** (.docx, .xlsx, .pptx, .odt, …): shrinks the embedded pictures. Text and formatting are untouched.
- **PDF to Word:** turns PDFs into editable .docx files, keeping headings, bold/italic, alignment and page breaks. Logos and signatures are copied as pictures; scanned pages come across as pictures.
- **Combine into one PDF:** join phone photos of documents, scans and PDFs into one file (A4, Letter or picture size), with an optional size limit.

## Development

```bash
npm install
npm run dev
npm run build
```

Every push to `main` is deployed to GitHub Pages by `.github/workflows/deploy.yml`.
