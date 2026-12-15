import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:image_picker/image_picker.dart';

import '../../services/visual_search_service.dart';
import '../../theme/app_theme.dart';
import '../../widgets/common.dart';
import '../../widgets/product_card.dart';
import '../product_detail/product_detail_screen.dart';

bool get _canUseCamera =>
    kIsWeb ||
    defaultTargetPlatform == TargetPlatform.android ||
    defaultTargetPlatform == TargetPlatform.iOS;

/// Asks for a photo (camera or gallery) and opens the results.
Future<void> startVisualSearch(BuildContext context) async {
  final photo = await pickSearchPhoto(context);
  if (photo == null || !context.mounted) return;
  await Navigator.push(
    context,
    MaterialPageRoute(builder: (_) => VisualSearchScreen(photo: photo)),
  );
}

/// Lets the shopper take or choose a photo. Photos are shrunk on the device
/// first: the search needs only a few hundred pixels, and smaller uploads
/// save mobile data.
Future<XFile?> pickSearchPhoto(BuildContext context) async {
  final source = _canUseCamera
      ? await showModalBottomSheet<ImageSource>(
          context: context,
          backgroundColor: AppTheme.surface,
          shape: const RoundedRectangleBorder(
            borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
          ),
          builder: (sheetContext) => SafeArea(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(8, 16, 8, 8),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 0, 16, 4),
                    child: Text(
                      'Search by photo',
                      style: GoogleFonts.kumbhSans(
                          fontSize: 18, fontWeight: FontWeight.w700),
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                    child: Text(
                      'Find items in our store that look like your photo.',
                      style: GoogleFonts.kumbhSans(
                          fontSize: 13, color: AppTheme.textMed),
                    ),
                  ),
                  ListTile(
                    leading: const Icon(Icons.photo_camera_outlined,
                        color: AppTheme.primary),
                    title: Text('Take a photo', style: GoogleFonts.kumbhSans()),
                    onTap: () =>
                        Navigator.pop(sheetContext, ImageSource.camera),
                  ),
                  ListTile(
                    leading: const Icon(Icons.photo_library_outlined,
                        color: AppTheme.primary),
                    title: Text('Choose from gallery',
                        style: GoogleFonts.kumbhSans()),
                    onTap: () =>
                        Navigator.pop(sheetContext, ImageSource.gallery),
                  ),
                ],
              ),
            ),
          ),
        )
      : ImageSource.gallery;
  if (source == null || !context.mounted) return null;

  try {
    return await ImagePicker().pickImage(
      source: source,
      maxWidth: 1024,
      maxHeight: 1024,
      imageQuality: 85,
    );
  } catch (error) {
    if (context.mounted) {
      showAppSnack(
        context,
        source == ImageSource.camera
            ? 'Could not open the camera. Check the app\'s camera permission.'
            : friendlyError(error),
        error: true,
      );
    }
    return null;
  }
}

class VisualSearchScreen extends StatefulWidget {
  const VisualSearchScreen({super.key, required this.photo});

  final XFile photo;

  @override
  State<VisualSearchScreen> createState() => _VisualSearchScreenState();
}

class _VisualSearchScreenState extends State<VisualSearchScreen> {
  Uint8List? _bytes;
  VisualSearchResult? _result;
  String? _error;
  bool _searching = true;

  @override
  void initState() {
    super.initState();
    _search();
  }

  Future<void> _search() async {
    setState(() {
      _searching = true;
      _error = null;
    });
    final service = context.read<VisualSearchService>();
    try {
      final bytes = _bytes ?? await widget.photo.readAsBytes();
      if (mounted) setState(() => _bytes = bytes);
      final result = await service.search(
          bytes, widget.photo.name.isEmpty ? 'photo.jpg' : widget.photo.name);
      if (!mounted) return;
      setState(() {
        _result = result;
        _searching = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = friendlyError(error);
        _searching = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final result = _result;
    return Scaffold(
      backgroundColor: AppTheme.background,
      appBar: AppBar(
        backgroundColor: AppTheme.background,
        elevation: 0,
        foregroundColor: AppTheme.primary,
        title: Text('Search by photo',
            style: GoogleFonts.kumbhSans(fontWeight: FontWeight.w700)),
        actions: [
          IconButton(
            tooltip: 'Use another photo',
            icon: const Icon(Icons.add_a_photo_outlined),
            onPressed: _searching
                ? null
                : () async {
                    final photo = await pickSearchPhoto(context);
                    if (photo == null || !context.mounted) return;
                    await Navigator.pushReplacement(
                      context,
                      MaterialPageRoute(
                          builder: (_) => VisualSearchScreen(photo: photo)),
                    );
                  },
          ),
        ],
      ),
      body: CustomScrollView(
        slivers: [
          SliverToBoxAdapter(child: _buildHeader(result)),
          if (_error != null)
            SliverFillRemaining(
              hasScrollBody: false,
              child: EmptyView(
                icon: Icons.cloud_off_outlined,
                title: 'Search failed',
                message: _error,
                action: ElevatedButton(
                  onPressed: _search,
                  child: const Text('TRY AGAIN'),
                ),
              ),
            )
          else if (result != null && result.products.isEmpty)
            const SliverFillRemaining(
              hasScrollBody: false,
              child: EmptyView(
                icon: Icons.image_search,
                title: 'Nothing similar in stock',
                message:
                    'Try a clearer close-up of the item, or ask us to source it with Buy for me.',
              ),
            )
          else if (result != null)
            SliverPadding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 40),
              sliver: SliverGrid(
                gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                  crossAxisCount: 2,
                  crossAxisSpacing: 12,
                  mainAxisSpacing: 12,
                  childAspectRatio: 0.62,
                ),
                delegate: SliverChildBuilderDelegate(
                  (context, index) => ProductCard(
                    product: result.products[index],
                    onTap: () => openProduct(context, result.products[index]),
                  ),
                  childCount: result.products.length,
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildHeader(VisualSearchResult? result) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              ClipRRect(
                borderRadius: BorderRadius.circular(12),
                child: Container(
                  width: 96,
                  height: 96,
                  color: AppTheme.cardBg,
                  child: _bytes == null
                      ? null
                      : Image.memory(_bytes!, fit: BoxFit.cover),
                ),
              ),
              const SizedBox(width: 14),
              Expanded(child: _buildSummary(result)),
            ],
          ),
          if (result != null && !result.isProduct) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: AppTheme.accentLight,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Text(
                'We couldn\'t spot a product clearly, so these are the closest matches by look. A close-up of the item works best.',
                style: GoogleFonts.kumbhSans(
                    fontSize: 13, color: AppTheme.textDark),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildSummary(VisualSearchResult? result) {
    if (_searching) {
      return Padding(
        padding: const EdgeInsets.only(top: 8),
        child: Row(
          children: [
            const SizedBox(
              width: 18,
              height: 18,
              child: CircularProgressIndicator(
                  strokeWidth: 2, color: AppTheme.primary),
            ),
            const SizedBox(width: 10),
            Text('Finding similar items…',
                style: GoogleFonts.kumbhSans(
                    fontSize: 14, fontWeight: FontWeight.w600)),
          ],
        ),
      );
    }
    if (result == null) return const SizedBox.shrink();

    final count = result.products.length;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          count == 0
              ? 'No similar items yet'
              : '$count similar item${count == 1 ? '' : 's'}',
          style:
              GoogleFonts.kumbhSans(fontSize: 18, fontWeight: FontWeight.w700),
        ),
        if (result.label != null) ...[
          const SizedBox(height: 8),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              _chip('Looks like: ${result.label}', highlighted: true),
              for (final color in result.colors.take(2)) _chip(color),
            ],
          ),
        ],
        const SizedBox(height: 6),
        Text(
          'Your photo is only used for this search and is not saved.',
          style: GoogleFonts.kumbhSans(fontSize: 11, color: AppTheme.textLight),
        ),
      ],
    );
  }

  Widget _chip(String text, {bool highlighted = false}) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: highlighted ? AppTheme.primary : AppTheme.surface,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(
            color: highlighted ? AppTheme.primary : AppTheme.divider),
      ),
      child: Text(
        text,
        style: GoogleFonts.kumbhSans(
          fontSize: 12,
          fontWeight: FontWeight.w600,
          color: highlighted ? Colors.white : AppTheme.textDark,
        ),
      ),
    );
  }
}
