'use client';

import {
  ActionIcon,
  Anchor,
  Container,
  Group,
  Paper,
  PaperProps,
  Stack,
  Text,
} from '@mantine/core';

import { IconDotsVertical } from '@tabler/icons-react';



const PAPER_PROPS: PaperProps = {
  p: 'md',
  shadow: 'md',
  radius: 'md',
};

function MainDashboard() {
//   const {
//     data: invoicesData,
//     loading: invoicesLoading,
//     error: invoicesError,
//   } = useFetchData('/mocks/Invoices.json');

  const actionButtons = [
    {
      label: 'Add Role',
      color: '#F1F3F5',
      textColor: '#495057',
      onClick: () => console.log('Edit User Clicked'),
    },
    {
      label: 'Add User',
      color: '#00b194',
      textColor: '#FFFFFF',
      onClick: () => console.log('New User Clicked'),
    },
  ];
  return (
    <>
      <>
        <title>User Management</title>
      </>
      <Container fluid>
        <Stack gap="lg">
          <Paper {...PAPER_PROPS}>
            {/* <PageHeader
              title="User Management"
              breadcrumbItems={items}
              actionButtons={actionButtons}
            /> */}
          </Paper>
          <Paper {...PAPER_PROPS}>
            <Group justify="space-between" mb="md">
              <Text fz="lg" fw={600}>
                User Management
              </Text>
              <ActionIcon>
                <IconDotsVertical size={18} />
              </ActionIcon>
            </Group>
            {/* <UserTable
              data={invoicesData}
              error={invoicesError}
              loading={invoicesLoading}
            /> */}
          </Paper>
        </Stack>
      </Container>
    </>
  );
}

export default MainDashboard;
