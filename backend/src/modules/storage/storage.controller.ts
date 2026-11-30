import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from '../../common/guards/auth.guard';
import { GetDownloadUrlAPI, RequestUploadUrlAPI } from '../../utils/routes/storage.routes';
import { CreateUploadUrlDto, DownloadUrlResponseDto, UploadUrlResponseDto } from './dto/storage.dto';
import { StorageActor } from './interfaces/storage.interface';
import { StorageService } from './storage.service';

@ApiTags('storage')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('storage')
export class StorageController {
  constructor(private readonly storageService: StorageService) {}

  @Post(RequestUploadUrlAPI.path)
  @ApiOperation({ summary: 'Generate a presigned S3 upload URL for an entity image' })
  @ApiResponse({ status: 201, type: UploadUrlResponseDto })
  requestUploadUrl(
    @Req() req: { user: StorageActor; permissions?: string[] },
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })) body: CreateUploadUrlDto,
  ): Promise<UploadUrlResponseDto> {
    return this.storageService.requestUploadUrl(body, req.user, req.permissions ?? []);
  }

  @Get(GetDownloadUrlAPI.path)
  @ApiOperation({ summary: 'Refresh a presigned S3 download URL for an authorised object key' })
  @ApiResponse({ status: 200, type: DownloadUrlResponseDto })
  getDownloadUrl(
    @Req() req: { user: StorageActor },
    @Query('key') key: string,
  ): Promise<DownloadUrlResponseDto> {
    return this.storageService.getAuthorizedDownloadUrl(key, req.user);
  }
}
