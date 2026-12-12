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
import Login from './pages/Login.jsx';
import { AuthProvider, RequireRole } from './auth.jsx';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <AuthProvider>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/app" element={<RequireRole roles={['superadmin', 'client']}><ClientDashboard /></RequireRole>} />
          <Route path="/app/reviewers" element={<RequireRole roles={['superadmin', 'senior', 'junior']}><ReviewerDashboard /></RequireRole>} />
          <Route path="/app/reviewers/:id" element={<RequireRole roles={['superadmin', 'senior', 'junior']}><ReviewerDashboard /></RequireRole>} />
          <Route path="/academy" element={<Academy />} />
          <Route path="/academy/students" element={<AcademyStudent />} />
          <Route path="/academy/students/:id" element={<AcademyStudent />} />
          <Route path="/academy/mentor" element={<AcademyMentor />} />
          <Route path="/academy/mentor/:id" element={<AcademyMentor />} />
          <Route path="/roadmap" element={<Roadmap />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
        </AuthProvider>
      </BrowserRouter>
    </MotionConfig>
  </React.StrictMode>,
);
