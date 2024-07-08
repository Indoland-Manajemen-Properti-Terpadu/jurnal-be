import '@mantine/core/styles.css';
import { MantineProvider } from '@mantine/core';
import { Router } from './router/index';
import '@/assets/fonts/font.css';

const theme = {
  fontFamily: 'Montserrat, sans-serif',
};
export default function App() {
  return (
    <MantineProvider theme={theme}>
      <Router />
    </MantineProvider>
  );
}
