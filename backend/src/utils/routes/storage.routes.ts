import { RequestMethod } from '@nestjs/common';
import { Service } from '../constants/service';

export const RequestUploadUrlAPI = {
  path: '/upload-url',
  endpoint: [`${Service.STORAGE_API_PREFIX}upload-url`],
  method: RequestMethod.POST,
  permissions: [],
  service: Service.STORAGE_SERVICE,
  sample: '/upload-url',
};

export const GetDownloadUrlAPI = {
  path: '/download-url',
  endpoint: [`${Service.STORAGE_API_PREFIX}download-url`],
  method: RequestMethod.GET,
  permissions: [],
  service: Service.STORAGE_SERVICE,
  sample: '/download-url',
};
