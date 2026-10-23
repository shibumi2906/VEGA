/** Stages151–154 placeholders. Not registered, no network, no implicit fallback to Fake. */
export class PendingRealProviders {
  text(): never {
    throw new Error('TEXT_PROVIDER_NOT_CONFIGURED');
  }
  image(): never {
    throw new Error('IMAGE_PROVIDER_NOT_CONFIGURED');
  }
  video(): never {
    throw new Error('VIDEO_PROVIDER_NOT_CONFIGURED');
  }
  translate(): never {
    throw new Error('MT_PROVIDER_NOT_CONFIGURED');
  }
}
