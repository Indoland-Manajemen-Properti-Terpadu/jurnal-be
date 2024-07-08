import classes from './Logo.module.css';
import { Group, Text, UnstyledButton, UnstyledButtonProps } from '@mantine/core';
import Link from 'next/link';
import Image from 'next/image';
import ProappsLogo from '@/assets/img/proapps-md-teal.svg'

type LogoProps = {
  href?: string;
} & UnstyledButtonProps;

const LogoProapps = ({ href, ...others }: LogoProps) => {
  return (
    <UnstyledButton className={classes.logo} component={Link} href={href || '/'} {...others}>
      <Group gap="xs">
        <Image src={ProappsLogo}  alt="Proapps Logo" />
        <Text fw={700}>Mantine admin</Text>
      </Group>
    </UnstyledButton>
  );
};

export default LogoProapps;
