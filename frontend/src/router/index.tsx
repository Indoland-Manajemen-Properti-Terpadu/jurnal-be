import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { CompanyProile } from '@/pages/CompanyProfile/CompanyProfile';
import { LoginPage } from '@/pages/Auth/Login/page';
import MainDashboard from '@/pages/Dashboard/MainDashboard/page';
// import { MainDashboard } from '@/pages/Dashboard/MainDashboard/page';

const router = createBrowserRouter([
  {
    path: '/',
    element: <CompanyProile />,
  },
  {
    path: '/login',
    element: <LoginPage />,
  },
  {
    path: '/dashboard',
    element: <MainDashboard />,
  },
  {
    path: '/result-report',
    element: <CompanyProile />,
  },
  {
    path: '/user-management',
    element: <CompanyProile />,
  },
]);

export function Router() {
  return <RouterProvider router={router} />;
}
