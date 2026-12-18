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
