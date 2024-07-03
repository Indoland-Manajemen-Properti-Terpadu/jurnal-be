import '@mantine/core/styles.css';
import { NavbarHeader } from '@/components/NavbarHeader/NavbarHeader';
import { MantineProvider, Container } from '@mantine/core';
import styles from './CompanyProfile.module.css';
import IconsCarousell from '../../../public/images/Circle-TealWhite.svg';
import { CarouselCompanyProfile } from '@/components/Carousell/Carousell';

export function CompanyProile() {
  const demoProps = {
    display: 'flex',
    bg: 'var(--mantine-color-black)',
    pading: 64,
    alignItems: 'flex-start',
    gap: '64px',
    alignSelf: 'stretch',
    borderRadius: '16px',
    h: 680,
    mt: 'md',
  };
  return (
    <>
      <NavbarHeader />
      <div style={{ padding: '20px' }}>
        <div className={styles.mainCard}>
          <div className={styles.frameParent}>
            <div className={styles.subHeadingParent}>
              <div className={styles.subHeading}>
                <img className={styles.illustrationShapes} alt="" src={IconsCarousell} />
                <div className={styles.multipleSolutions}>multiple solutions</div>
              </div>
              <div className={styles.heading}>
                <b className={styles.saasForManageContainer}>
                  <p className={styles.saasForManageYourBuilding}>
                    <span className={styles.saasFor}>{`Saas for `}</span>
                    <span className={styles.manage}>Manage</span>
                    <span> Your Building</span>
                  </p>
                  <p className={styles.saasForManageYourBuilding}>{`& Finance`}</p>
                </b>
              </div>
            </div>
            <div className={styles.frameGroup}>
              <div className={styles.frameContainer}>
                <div className={styles.parent}>
                  <b className={styles.b}>30</b>
                  <div className={styles.wrapper}>
                    <b className={styles.b}>+</b>
                  </div>
                </div>
                <div className={styles.building}>Building</div>
              </div>
              <div className={styles.frameContainer}>
                <div className={styles.parent}>
                  <b className={styles.b}>200</b>
                  <div className={styles.wrapper}>
                    <b className={styles.b}>+</b>
                  </div>
                </div>
                <div className={styles.tower}>Tower</div>
              </div>
              <div className={styles.frameContainer}>
                <div className={styles.parent}>
                  <b className={styles.b}>20</b>
                  <div className={styles.wrapper}>
                    <b className={styles.b}>+</b>
                  </div>
                </div>
                <div className={styles.tower}>Finance</div>
              </div>
              <div className={styles.frameContainer}>
                <div className={styles.parent}>
                  <b className={styles.b}>4000</b>
                  <div className={styles.wrapper}>
                    <b className={styles.b}>+</b>
                  </div>
                </div>
                <div className={styles.tower}>Tenant</div>
              </div>
            </div>
            <div className={styles.buttonParent}>
              <div className={styles.button}>
                <div className={styles.button1}>Start with us</div>
              </div>
              <div className={styles.button2}>
                <div className={styles.button3}>Pricing</div>
                <img className={styles.rightIcon} alt="" src="Right Icon.svg" />
              </div>
            </div>
          </div>
          <div className={styles.imgBoxxy}>
            <img className={styles.image1Icon} alt="" src="image 1.png" />
            <div className={styles.indicadors}>
              <div className={styles.indicador} />
              <div className={styles.indicador1} />
              <div className={styles.indicador1} />
              <div className={styles.indicador1} />
              <div className={styles.indicador1} />
            </div>
          </div>
        </div>
        {/* <Container {...demoProps}>
        <Container>
        <img src={IconsCarousell} alt="Proapps Logo" width="50" height="50" />
        </Container>
      </Container> */}
      </div>
    </>
  );
}
