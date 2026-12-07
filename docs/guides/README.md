# How-to guides

The PDFs people download from the admin page are built from the HTML files in this folder:

| Source | PDF (served from `public/`) | Linked from |
| --- | --- | --- |
| `scorecard-photos.html` | `public/guides/ucg-scorecard-photos-guide.pdf` | Scorecard photos tab |
| `inquiries.html` | `public/guides/ucg-inquiries-guide.pdf` | Inquiries tab |

The screenshots in `img/` were taken on the **local emulators with invented demo data**. Never use real athletes, scores or photos here: the repo is public.

To rebuild a PDF after editing its HTML, print it with Chrome (run from the repo root):

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --no-pdf-header-footer --print-to-pdf=public/guides/ucg-inquiries-guide.pdf "file://$PWD/docs/guides/inquiries.html"
```

When the screens change, retake the affected screenshots so the guides match the app.
