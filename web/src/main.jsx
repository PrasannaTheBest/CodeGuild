import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import './index.css';
import Landing from './pages/Landing.jsx';
import ClientDashboard from './pages/ClientDashboard.jsx';
import ReviewerDashboard from './pages/ReviewerDashboard.jsx';
import Roadmap from './pages/Roadmap.jsx';
import Academy from './pages/Academy.jsx';
import AcademyStudent from './pages/AcademyStudent.jsx';
import AcademyMentor from './pages/AcademyMentor.jsx';
import NotFound from './pages/NotFound.jsx';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/app" element={<ClientDashboard />} />
          <Route path="/app/reviewers" element={<ReviewerDashboard />} />
          <Route path="/app/reviewers/:id" element={<ReviewerDashboard />} />
          <Route path="/academy" element={<Academy />} />
          <Route path="/academy/students" element={<AcademyStudent />} />
          <Route path="/academy/students/:id" element={<AcademyStudent />} />
          <Route path="/academy/mentor" element={<AcademyMentor />} />
          <Route path="/academy/mentor/:id" element={<AcademyMentor />} />
          <Route path="/roadmap" element={<Roadmap />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </MotionConfig>
  </React.StrictMode>,
);
