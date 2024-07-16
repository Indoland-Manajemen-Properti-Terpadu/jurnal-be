import { ActionIcon, Box, Code, Flex, Group, rem, ScrollArea, Text, Image } from '@mantine/core';
import {
  IconChartPie3,
  IconReport,
  IconBuildingBank,
  IconBusinessplan,
  IconShoppingCart,
  IconReportMoney,
  IconAddressBook,
  IconReceipt2,
  IconLayersSubtract,
  IconFileInvoice,
  IconList,
  IconSettings,
} from '@tabler/icons-react';
import { LinksGroup } from './Links/page';
import classes from './page.module.css';
import { useMediaQuery } from '@mantine/hooks';
import LogoProapps from '@/assets/img/proapps-md-transparent.svg';
import UserProfileButton from '../UserButton/page';
import UserProfileData from '../../../public/mocks/UserProfile.json';

const mockdata = [
  {
    title: 'MAIN',
    links: [
      { label: 'Dashboard', icon: IconChartPie3, link: '/dashboard' },
      {
        label: 'Result Reports',
        icon: IconReport,
        link: '/result-reports',
      },
    ],
  },
  {
    title: 'Finance',
    links: [
      { label: 'Bank & Cash', icon: IconBuildingBank, link: '/finance/bank-cash' },
      { label: 'Setting Budget', icon: IconBusinessplan, link: '/finance/setting-budget' },
      { label: 'Purchasing', icon: IconShoppingCart, link: '/finance/purchasing' },
      { label: 'Cost', icon: IconReportMoney, link: '/finance/cost' },
      { label: 'Contact', icon: IconAddressBook, link: '/finance/contact' },
    ],
  },
  {
    title: 'Stock & Production',
    links: [
      { label: 'Stock', icon: IconReceipt2, link: '/stock' },
      { label: 'Production', icon: IconLayersSubtract, link: '/production' },
      { label: 'Fullfillment', icon: IconReceipt2, link: '/fullfillment' },
      { label: 'Assets', icon: IconLayersSubtract, link: '/assets' },
      {
        label: 'Invoices',
        icon: IconFileInvoice,
        links: [
          {
            label: 'List',
            link: '/invoices/list',
          },
          {
            label: 'Details',
            link: '/invoices/details',
          },
        ],
      },
    ],
  },
  {
    title: 'Setting Menu',
    links: [
      { label: 'Changelog', icon: IconList, link: '/changelog' },
      {
        label: 'Settings',
        icon: IconSettings,
        links: [
          {
            label: 'Company Profile',
            link: '/settings/company-profile',
          },
          {
            label: 'User Management',
            link: '/settings/user-management',
          },
          {
            label: 'Approval',
            link: '/settings/approval',
          },
        ],
      },
    ],
  },
];

type NavigationProps = {
  onClose: () => void;
};

const NavbarComponent = ({ onClose }: NavigationProps) => {
  const tablet_match = useMediaQuery('(max-width: 768px)');

  const links = mockdata.map((item) => (
    <Box pl={0} mb="md" key={item.title}>
      <Text tt="uppercase" size="xs" pl="md" fw={500} mb="sm" className={classes.linkHeader}>
        {item.title}
      </Text>
      {item.links.map((linkItem) => (
        <LinksGroup {...linkItem} key={linkItem.label} closeSidebar={onClose} />
      ))}
    </Box>
  ));

  return (
    <nav className={classes.navbar}>
      <div className={classes.header}>
        <Group justify="space-between">
          <Image src={LogoProapps} style={{ width: rem(120) }} />
        </Group>
      </div>

      <ScrollArea className={classes.links}>
        <div className={classes.linksInner}>{links}</div>
      </ScrollArea>

      <div className={classes.footer}>
        <UserProfileButton
          email={UserProfileData.email}
          image={UserProfileData.avatar}
          name={UserProfileData.name}
        />
      </div>
    </nav>
  );
};

export default NavbarComponent;
