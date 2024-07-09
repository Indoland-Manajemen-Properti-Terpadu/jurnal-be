import React from 'react';
import PageHeader from '@/components/PageHeader/PageHeader';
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
import MainDashboardLayout from '../layout';
import MainDashboard from '@/pages/Dashboard/MainDashboard/page';
import SettingMenuLayout from '../layout';
import UserTable from '@/components/UserTable/UserTable';
import useFetchData from '@/hooks/useFetchData';

const items = [
  { title: 'Settings', href: '#' },
  { title: 'User Management', href: '#' },
].map((item, index) => (
  <Anchor href={item.href} key={index}>
    {item.title}
  </Anchor>
));

const PAPER_PROPS: PaperProps = {
  p: 'md',
  shadow: 'md',
  radius: 'md',
};

function UserManagement() {
  const {
    data: UsersData,
    loading: UsersLoading,
    error: UsersError,
  } = useFetchData('/mocks/Users.json');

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
    <SettingMenuLayout>
      <title>User Management</title>
      <Container fluid>
        <Stack gap="lg">
          <Paper {...PAPER_PROPS}>
            <PageHeader
              title="User Management"
              breadcrumbItems={items}
              actionButtons={actionButtons}
            />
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
            <UserTable data={UsersData} error={UsersError} loading={UsersLoading} />
          </Paper>
        </Stack>
      </Container>
    </SettingMenuLayout>
  );
}

export default UserManagement;
