import { describe, it, expect, beforeEach } from 'vitest';
import { DEFAULT_PERSONAL_CONTEXT, withoutRetiredOpportunitySettings } from '../src/services/aimContextService';
import { jobScannerService } from '../src/services/jobScannerService';
import { driveService } from '../src/services/driveService';
import { storageService, DEFAULT_PROFILE } from '../src/services/storage';

describe('Real-Data Integrity & Zero-Fabrication', () => {
  beforeEach(() => {
    storageService.clearAllData();
  });

  it('jobScannerService does not fabricate live jobs without verified provider', () => {
    // When demo data is disabled (the default), no mock or demo listings should be returned as verified
    jobScannerService.setDemoDataAllowed(false);
    const listings = jobScannerService.getListings();
    expect(listings.every((l) => !l.is_mock && !l.isMock && l.provenance === 'verified')).toBe(true);
  });

  it('retired opportunity settings cannot silently enable a filter or weekday scan', () => {
    const legacy = { ...DEFAULT_PERSONAL_CONTEXT, location: 'Fictional city', hasPersonalVehicle: true, needsEmployerVehicle: true, autoScanWeekdays: true, transportation: { ...DEFAULT_PERSONAL_CONTEXT.transportation, hasPersonalVehicle: true, needsEmployerVehicle: true } };
    const updated = withoutRetiredOpportunitySettings(legacy);
    expect(updated).toMatchObject({ location: 'Fictional city', hasPersonalVehicle: true, needsEmployerVehicle: false, autoScanWeekdays: false, transportation: { hasPersonalVehicle: true, needsEmployerVehicle: false } });
    expect(legacy.needsEmployerVehicle).toBe(true);
    const ownCarJob = { vehiclePolicy: 'personal_required' as const, role: 'Fictional delivery role' };
    expect(jobScannerService.evaluateFit(ownCarJob, updated).fitRating).not.toBe('excluded');
    expect(jobScannerService.evaluateFit(ownCarJob, { ...updated, hasPersonalVehicle: false, transportation: { ...updated.transportation, hasPersonalVehicle: false } }).fitRating).toBe('excluded');
  });

  it('driveService rejects export when unauthenticated without pretending success', async () => {
    driveService.disconnect();
    const result = await driveService.exportDocumentToDrive({
      title: 'Test Blueprint',
      content: '# Test Content',
    });

    expect(result.success).toBe(false);
    expect(result.message).toContain('not connected');
  });

  it('driveService.requestAccessToken rejects when client ID or environment is missing', async () => {
    await expect(driveService.requestAccessToken('')).rejects.toThrow();
  });

  it('storageService.clearAllData completely resets user profile to unpersonalized state', () => {
    storageService.saveProfile({
      id: 'test-user',
      name: 'Jane Doe',
      email: 'jane@example.com',
      desiredIdentity: 'Creator',
      coreMission: 'Empower communities',
      currentMonthlyIncome: 5000,
      targetMonthlyIncome: 10000,
      primaryObstacle: 'Time management',
      topSkills: ['Writing'],
      coreValues: ['Integrity'],
      ninetyDayTrajectory: 'Launch publication',
      onboardingCompleted: true,
    });

    storageService.clearAllData();
    const current = storageService.getProfile();
    expect(current.name).toBe('');
    expect(current.email).toBe('');
    expect(current.onboardingCompleted).toBe(false);
  });
});
