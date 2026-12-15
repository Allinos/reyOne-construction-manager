import { Routes, Route } from 'react-router-dom';
import DocumentsPage from './DocumentsPage';
import DocumentEditorPage from './DocumentEditorPage';

export default function DocumentsModule() {
  return (
    <Routes>
      <Route index element={<DocumentsPage />} />
      <Route path="new" element={<DocumentEditorPage />} />
      <Route path=":id/edit" element={<DocumentEditorPage />} />
    </Routes>
  );
}
