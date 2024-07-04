import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { CompanyProile } from '@/pages/CompanyProfile/CompanyProfile';

const router = createBrowserRouter([
  {
    path: '/',
    element: <CompanyProile />,
  },
]);

export function Router() {
  return <RouterProvider router={router} />;
}
