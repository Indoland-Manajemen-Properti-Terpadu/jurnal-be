import { ActionIcon, Box, Code, Flex, Group, rem, ScrollArea, Text, Image } from '@mantine/core';
import {
  IconChartArcs3,
  IconSettings,
  IconList,
  IconReceipt2,
  IconLayersSubtract,
  IconFileInvoice,
  IconBrandAuth0,
  IconBriefcase,
  IconCalendar,
  IconListDetails,
  IconLogin2,
  IconMessages,
  IconRotateRectangle,
  IconUserCircle,
  IconUserPlus,
  IconUserShield,
  IconChartPie3,
  IconReport,
  IconBuildingBank,
  IconBusinessplan,
  IconShoppingCart,
  IconReportMoney,
  IconAddressBook,
} from '@tabler/icons-react';
import { LinksGroup } from './Links/page';
// import { Logo } from './Logo';
import classes from './page.module.css';
import { useMediaQuery } from '@mantine/hooks';
import LogoProapps from '@/assets/img/proapps-md-transparent.svg';
import UserProfileButton from '../UserButton/page';
import UserProfileData from'@/assets/mocks/UserProfile.json';

const mockdata = [
  {
    title: 'MAIN',
    links: [
      { label: 'Dashboard', icon: IconChartPie3, link: '' },
      {
        label: 'Result Reports',
        icon: IconReport,
        link: '',
      },
      
    ],
  },
  {
    title: 'Finance',
    links: [
      { label: 'Bank & Cash', icon: IconBuildingBank, link: '' },
      { label: 'Setting Budget', icon: IconBusinessplan, link: '' },
      { label: 'Purchasing', icon: IconShoppingCart, link: '' },
      { label: 'Cost', icon: IconReportMoney, link: '' },
      {label:'Contact', icon: IconAddressBook, link:''},
    ],
  },
  {
    title: 'Stock & Production',
    links: [
      { label: 'Stock', icon: IconReceipt2, link: '' },
      { label: 'Production', icon: IconLayersSubtract, link: '' },
      { label: 'Fullfillment', icon: IconReceipt2, link: '' },
      { label: 'Assets', icon: IconLayersSubtract, link: '' },
      {
        label: 'Invoices',
        icon: IconFileInvoice,
        links: [
          {
            label: 'List',
            link: '',
          },
          {
            label: 'Details',
            link: '',
          },
        ],
      },
    ],
  },
  {
    title: 'Setting Menu',
    links: [
      { label: 'Changelog', icon: IconList },
      {
        label: 'Settings',
        icon: IconSettings,
        links: [
          {
            label: 'Company Profile',
            link: '',
          },
          {
            label: 'User Management',
            link: '',
          },
          {
            label: 'Approval',
            link: '',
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
        <LinksGroup
          key={linkItem.label}
          label={linkItem.label}
          icon={linkItem.icon}
          // link={linkItem.link}
        />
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
