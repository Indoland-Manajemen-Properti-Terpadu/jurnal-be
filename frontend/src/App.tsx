import '@mantine/core/styles.css';
import { MantineProvider } from '@mantine/core';
<<<<<<< HEAD
import { Router } from './Router';
import { theme } from './theme';

export default function App() {
  return (
    <MantineProvider theme={theme}>
      <Router />
=======
import { ModalsProvider } from '@mantine/modals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Router } from './router/index';
import '@/assets/fonts/font.css';

const theme = {
  fontFamily: 'Montserrat, sans-serif',
};

const queryClient = new QueryClient();
export default function App() {
  return (
    <MantineProvider theme={theme}>
      <QueryClientProvider client={queryClient}>
        <ModalsProvider>
          <Router />
        </ModalsProvider>
      </QueryClientProvider>
>>>>>>> f5b2120807227874c1c2891267103a648f516a3c
    </MantineProvider>
  );
}
