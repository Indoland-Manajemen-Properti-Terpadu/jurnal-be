jest.mock('../../../src/config/logger', () => ({ info: jest.fn() }));

const { CompanyProfile } = require('../../../src/modules/companyProfile/companyProfile.model');
const { updateCompanyProfile } = require('../../../src/modules/companyProfile/companyProfile.service');
const { body } = require('../../../src/modules/companyProfile/companyProfile.validations').updateCompanyProfile;

describe('Company Profile is_profit', () => {
  const site = '507f191e810c19729de860ea';
  const user = '507f191e810c19729de860eb';

  test('defaults to true for new and existing profiles without the flag', () => {
    const profile = new CompanyProfile({ site });
    expect(profile.toJSON().is_profit).toBe(true);
    expect(CompanyProfile.hydrate({ _id: profile.id, site }).toJSON().is_profit).toBe(true);
  });

  test.each([true, false])('saves and returns %s, preserving it on partial updates', async (value) => {
    const profile = new CompanyProfile({ site, is_profit: !value });
    jest.spyOn(CompanyProfile, 'findOne').mockReturnValue({ populate: jest.fn().mockResolvedValue(profile) });
    const save = jest.spyOn(profile, 'save').mockResolvedValue(profile);
    const input = await body.validateAsync({ is_profit: value });
    const updated = await updateCompanyProfile(site, input, user);
    expect(save).toHaveBeenCalledTimes(1);
    expect(updated.toJSON().is_profit).toBe(value);

    const renamed = await updateCompanyProfile(site, await body.validateAsync({ name: 'Demo' }), user);
    expect(renamed.toJSON()).toMatchObject({ name: 'Demo', is_profit: value });
  });

  test.each([null, 0, 1, 'false', 'true'])('rejects non-boolean %p', (value) => {
    expect(body.validate({ is_profit: value }).error).toBeDefined();
  });
});

describe('Company Profile identity persistence (PRO-117)', () => {
  const site = '507f191e810c19729de860ea';
  const user = '507f191e810c19729de860eb';

  test.each(['001234567801200', '0001234567801200', '00.123.456.7-801.200', ''])(
    'saves NPWP %p and preserves the postal code as text',
    async (npwp) => {
      const profile = new CompanyProfile({ site });
      jest.spyOn(CompanyProfile, 'findOne').mockReturnValue({ populate: jest.fn().mockResolvedValue(profile) });
      const save = jest.spyOn(profile, 'save').mockResolvedValue(profile);
      const input = await body.validateAsync({ npwp, postalCode: npwp ? '00123' : '' });

      const updated = await updateCompanyProfile(site, input, user);

      expect(save).toHaveBeenCalledTimes(1);
      expect(updated.toJSON()).toMatchObject({ npwp, postalCode: input.postalCode });
    }
  );

  test('does not rewrite or reject existing invalid identity fields when they are omitted from an update', async () => {
    const profile = new CompanyProfile({ site, npwp: '12ab3', postalCode: 'abc' });
    jest.spyOn(CompanyProfile, 'findOne').mockReturnValue({ populate: jest.fn().mockResolvedValue(profile) });
    jest.spyOn(profile, 'save').mockImplementation(() => profile.validate());

    const updated = await updateCompanyProfile(site, await body.validateAsync({ phone: '' }), user);

    expect(updated.toJSON()).toMatchObject({ npwp: '12ab3', postalCode: 'abc', phone: '' });
  });
});
