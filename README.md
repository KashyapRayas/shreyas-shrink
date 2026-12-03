# Shreya's Shrink

Shrink, combine, convert and tidy photos, PDFs and Word files. Made for Shreya, my lil sister. xoxo

**Everything runs in your browser.** Files are never uploaded anywhere, so it's safe for confidential documents.

## What it does

- **Compress to a size limit:** pick 100 KB, 200 KB, 500 KB, 1 MB, 2 MB, 5 MB, 10 MB, any custom size, or "no limit". The app finds the best quality that fits under it.
- **Photos** (JPG, PNG, WebP, HEIC from iPhone, GIF, BMP): quality is tuned and dimensions are reduced only if needed. Options: resize by percentage, fit within a box, or set an exact size; choose JPG, PNG or WebP; convert to black & white; set the DPI.
- **PDFs:** first shrinks the pictures inside, so text stays selectable and searchable. Pages are turned into images only if that's the only way to reach the size.
- **Word / Excel / PowerPoint** (.docx, .xlsx, .pptx, .odt, …): shrinks the embedded pictures. Text and formatting are untouched.
- **Convert:** turns PDFs into editable .docx files, keeping headings, bold/italic, alignment and page breaks (logos and signatures are copied as pictures; scanned pages come across as pictures), or into one picture per page (JPG or PNG, 150 to 300 DPI).
- **Combine into one PDF:** join phone photos of documents, scans and PDFs into one file (A4, Letter or picture size), with an optional size limit.
- **Pages:** see every page of a PDF, then rotate, remove, reorder, keep only a range like `1-3, 7`, or save one file per page.
- **Stamp:** add a CONFIDENTIAL / DRAFT / PRIVILEGED & CONFIDENTIAL (or custom) watermark and page numbers: plain, "Page 1 of 10" or Bates numbers with a prefix, start and digit count, carried on across several files.
- **Scans:** reads scanned PDFs (English) and makes them searchable, or pulls the words out as a text file. Language data is bundled, so nothing is downloaded or uploaded.
- **Sign:** draw, type or upload a signature, drop it (and a date or initials) onto any page, and save. It is a picture of a signature, not a certified digital signature.
- **Redact:** drag boxes over private text, or type names and numbers to mark every match. Marked pages are saved as pictures, so the covered text is truly gone.
- **Clean:** shows then removes hidden author, company, software and GPS details from PDFs, Word/Excel/PowerPoint files and photos (JPG and PNG are cleaned losslessly). Word comments and tracked changes are reported but not removed.

## Development

```bash
npm install
npm run dev
npm run build
```

Every push to `main` is deployed to GitHub Pages by `.github/workflows/deploy.yml`.
