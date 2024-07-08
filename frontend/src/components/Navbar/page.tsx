import { ActionIcon, Box, Code, Flex, Group, ScrollArea, Text } from '@mantine/core';
import {
  IconNotes,
  IconCalendarStats,
  IconGauge,
  IconPresentationAnalytics,
  IconFileAnalytics,
  IconAdjustments,
  IconLock,
  IconChartInfographic,
  IconChartBar,
  IconChartArcs3,
} from '@tabler/icons-react';
import { UserButton } from './../UserButton/page';
import { LinksGroup } from './Links/page';
// import { Logo } from './Logo';
import classes from './page.module.css';
import { useMediaQuery } from '@mantine/hooks';

const mockdata = [
  // { label: 'Dashboard', icon: IconGauge, Links:'/'},
  {
    title: 'MAIN',
    links: [
      { label: 'Dashboard', icon: IconChartBar, link: '/' },
      {
        label: 'Result Reports',
        icon: IconChartInfographic,
        link: '/',
      },
      { label: 'SaaS', icon: IconChartArcs3, link: '/' },
    ],
  }
];

type NavigationProps = {
  onClose: () => void;
};

 const  NavbarComponent= ({ onClose }: NavigationProps) => {
  const tablet_match = useMediaQuery('(max-width: 768px)');
  // const links = mockdata.map((item) => <LinksGroup {...item} key={item.label} />);

  const links = mockdata.map((m) => (
    <Box pl={0} mb="md" key={m.title}>
      <Text
        tt="uppercase"
        size="xs"
        pl="md"
        fw={500}
        mb="sm"
        className={classes.linkHeader}
      >
        {m.title}
      </Text>
      {m.links.map((item) => (
        <LinksGroup
          key={item.label}
          {...item}
          // closeSidebar={() => {
          //   setTimeout(() => {
          //     onClose();
          //   }, 250);
          // }}
        />
      ))}
    </Box>
  ));


  return (
    <nav className={classes.navbar}>
      <div className={classes.header}>
        <Group justify="space-between">
          {/* <Logo style={{ width: rem(120) }} /> */}
          <Code fw={700}>v3.1.2</Code>
        </Group>
      </div>

      <ScrollArea className={classes.links}>
        <div className={classes.linksInner}>{links}</div>
      </ScrollArea>

      <div className={classes.footer}>
        <UserButton />
      </div>
    </nav>
  );

}

export default NavbarComponent;