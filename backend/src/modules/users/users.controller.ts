import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Req, UseGuards, ValidationPipe } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Assignment } from "../rbac/access-context";
import { CurrentAssignmentsAPI, GetLoggedInUserDetailsAPI, UpdateOwnPhoneAPI, UpdatePasswordAPI } from '../../utils/routes/users.routes';
import { Permissions as RequirePermissions } from '../../utils/decorators/permission.decorator';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { CurrentUserDto, UpdateOwnPhoneDto, UpdatePasswordDto, UpdatePasswordResponseDto } from './dtos/user.dto';
import { AuthGuard } from '../../common/guards/auth.guard';
import { CreateUserDto, UpdateUserDto, UserDto } from './dtos/user.dto';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) { }

  @Post()
  @ApiOperation({ summary: 'Create a user in the current organisation' })
  @ApiResponse({ status: 201, type: UserDto })
  create(@Req() req: any, @Body() userData: CreateUserDto): Promise<UserDto> {
    return this.usersService.create(userData, req.user.uid, req.user.orgId);
  }

  @Get()
  @ApiOperation({ summary: 'List users in the current organisation' })
  @ApiResponse({ status: 200, type: [UserDto] })
  findAll(@Req() req: any): Promise<UserDto[]> {
    return this.usersService.findAll(req.user.uid, req.user.orgId);
  }

  @Get(CurrentAssignmentsAPI.path)
  currentAssignments(@Req() req: { user: { uid: string } }): Promise<Assignment[]> {
    return this.usersService.currentAssignments(req.user.uid);
  }

  @Get(GetLoggedInUserDetailsAPI.path)
  @ApiOperation({ summary: 'Get the logged-in user profile' })
  @ApiResponse({ status: 200, type: CurrentUserDto })
  findCurrentUser(@Req() req: { user: { uid: string } }): Promise<CurrentUserDto> {
    return this.usersService.findCurrentUser(req.user.uid);
  }

  @Patch(UpdateOwnPhoneAPI.path)
  @UseGuards(PermissionsGuard)
  @RequirePermissions(...UpdateOwnPhoneAPI.permissions)
  @ApiOperation({ summary: 'Update the logged-in user’s phone number or profile image' })
  updateOwnPhone(
    @Req() req: { user: { uid: string } },
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })) data: UpdateOwnPhoneDto,
  ): Promise<UpdateOwnPhoneDto> {
    return this.usersService.updateOwnProfile(req.user.uid, data);
  }

  @Post(UpdatePasswordAPI.path)
  @ApiOperation({ summary: 'Update the logged-in user’s password' })
  @ApiResponse({ status: 201, type: UpdatePasswordResponseDto })
  updateOwnPassword(
    @Req() req: { user: { uid: string } },
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })) data: UpdatePasswordDto,
  ): Promise<UpdatePasswordResponseDto> {
    return this.usersService.updateOwnPassword(req.user.uid, data);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a user by UUID' })
  @ApiResponse({ status: 200, type: UserDto })
  findById(@Req() req: any, @Param('id', ParseUUIDPipe) id: string): Promise<UserDto> {
    return this.usersService.findById(id, req.user.uid, req.user.orgId);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a user profile' })
  @ApiResponse({ status: 200, type: UserDto })
  update(
    @Req() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() userData: UpdateUserDto,
  ): Promise<UserDto> {
    return this.usersService.update(id, userData, req.user.uid, req.user.orgId);
  }
}
