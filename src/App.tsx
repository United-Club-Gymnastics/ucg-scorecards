import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';

// Separate bundles: a volunteer's phone on a weak signal loads only the capture page.
const AdminPage = lazy(() => import('./pages/AdminPage'));
const CapturePage = lazy(() => import('./pages/CapturePage'));
// Inquiries: each screen its own bundle too (the athlete's video page stays small).
const InquiryPage = lazy(() => import('./pages/InquiryPage'));
const VideoUploadPage = lazy(() => import('./pages/VideoUploadPage'));
const StaffPage = lazy(() => import('./pages/StaffPage'));
const QueuePage = lazy(() => import('./pages/QueuePage'));
const PrintPage = lazy(() => import('./pages/PrintPage'));

export default function App() {
  return (
    <Suspense fallback={<p role="status" className="app-loading">Loading…</p>}>
      <Routes>
        <Route path="/s/*" element={<CapturePage />} />
        <Route path="/i/*" element={<InquiryPage />} />
        <Route path="/v/*" element={<VideoUploadPage />} />
        <Route path="/staff/*" element={<StaffPage />} />
        <Route path="/q/*" element={<QueuePage />} />
        <Route path="/print/*" element={<PrintPage />} />
        <Route path="*" element={<AdminPage />} />
      </Routes>
    </Suspense>
  );
}
